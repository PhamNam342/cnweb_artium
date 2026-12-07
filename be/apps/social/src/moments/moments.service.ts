import type { AuthUser } from '@app/common';
import { Page, toPage } from '@app/common';
import {
  CloudinaryService,
  MediaResourceInfo,
  UploadTicket,
} from '@app/storage';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In, MoreThan } from 'typeorm';
import { ArtworkSummary } from '../summaries/artwork-summary.entity';
import { CreateMomentDto, MyMomentsQueryDto } from './dto/moment.dto';
import { MomentArtwork } from './entities/moment-artwork.entity';
import { Moment, MomentMediaType } from './entities/moment.entity';
import { MomentMapper, MomentResponse } from './moment.mapper';
import { MOMENT_FOLDER, MOMENT_LIMITS } from './moment-rules';

export type MomentUploadTicket = UploadTicket & {
  maxBytes: number;
  maxDurationSec: number | null;
};

const MB = 1024 * 1024;

@Injectable()
export class MomentsService {
  private readonly logger = new Logger(MomentsService.name);
  private readonly ttlHours: number;
  private readonly dailyLimit: number;

  constructor(
    private readonly dataSource: DataSource,
    private readonly cloudinary: CloudinaryService,
    private readonly mapper: MomentMapper,
    config: ConfigService,
  ) {
    this.ttlHours = Number(config.get('MOMENT_TTL_HOURS', 24));
    this.dailyLimit = Number(config.get('MOMENT_DAILY_LIMIT', 20));
  }

  private folder(userId: string): string {
    return this.cloudinary.folderFor(MOMENT_FOLDER, userId);
  }

  uploadTicket(user: AuthUser, mediaType: MomentMediaType): MomentUploadTicket {
    const video = mediaType === MomentMediaType.Video;
    return {
      ...this.cloudinary.createUploadTicket(this.folder(user.id), 1, mediaType),
      maxBytes: video
        ? MOMENT_LIMITS.maxVideoBytes
        : MOMENT_LIMITS.maxImageBytes,
      maxDurationSec: video ? MOMENT_LIMITS.maxVideoSeconds : null,
    };
  }

  /**
   * Đăng moment từ file đã upload lên Cloudinary.
   * Mọi lần từ chối SAU KHI đã xác minh file là của người này đều xóa file vừa upload (không để rác trên Cloudinary).
   */
  async create(user: AuthUser, dto: CreateMomentDto): Promise<MomentResponse> {
    const { media } = dto;
    if (!media.publicId.startsWith(`${this.folder(user.id)}/`)) {
      throw new BadRequestException('Tệp tải lên không hợp lệ');
    }
    if (
      !this.cloudinary.verifyUploadResult(
        media.publicId,
        media.version,
        media.signature,
      )
    ) {
      throw new BadRequestException('Tệp tải lên không hợp lệ');
    }

    const reject = async (err: HttpException): Promise<never> => {
      await this.cloudinary.destroy([media.publicId], media.mediaType);
      throw err;
    };

    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const today = await this.dataSource.getRepository(Moment).count({
      where: { userId: user.id, createdAt: MoreThan(since) },
    });
    if (today >= this.dailyLimit) {
      await reject(
        new HttpException(
          'Bạn đã đăng quá nhiều moment hôm nay',
          HttpStatus.TOO_MANY_REQUESTS,
        ),
      );
    }

    const resource = await this.cloudinary.getResource(
      media.publicId,
      media.mediaType,
    );
    if (!resource) {
      throw new BadRequestException('Không tìm thấy tệp đã tải lên');
    }
    const problem = this.checkMedia(media.mediaType, resource);
    if (problem) await reject(new BadRequestException(problem));

    const artworkIds = dto.artworkIds ?? [];
    if (artworkIds.length) {
      const owned = await this.dataSource.getRepository(ArtworkSummary).count({
        where: { artworkId: In(artworkIds), sellerId: user.id, isPublic: true },
      });
      if (owned !== artworkIds.length) {
        await reject(new BadRequestException('Tác phẩm gắn kèm không hợp lệ'));
      }
    }

    const isVideo = media.mediaType === MomentMediaType.Video;
    const version = resource.version || media.version;
    const now = new Date();
    return this.dataSource.transaction(async (m) => {
      const moment = await m.save(
        m.create(Moment, {
          userId: user.id,
          caption: dto.caption ?? null,
          mediaType: media.mediaType,
          mediaPublicId: media.publicId,
          mediaUrl: isVideo
            ? this.cloudinary.videoUrl(media.publicId, version)
            : this.cloudinary.imageUrl(media.publicId, version, 'full'),
          thumbnailUrl: isVideo
            ? this.cloudinary.videoThumbnailUrl(media.publicId, version)
            : this.cloudinary.imageUrl(media.publicId, version, 'thumb'),
          durationSec:
            isVideo && resource.duration !== null
              ? resource.duration.toFixed(2)
              : null,
          createdAt: now,
          expiresAt: new Date(now.getTime() + this.ttlHours * 3600 * 1000),
        }),
      );
      if (artworkIds.length) {
        await m.insert(
          MomentArtwork,
          artworkIds.map((artworkId, i) => ({
            momentId: moment.id,
            artworkId,
            displayOrder: i,
          })),
        );
      }
      const [res] = await this.mapper.toResponses(m, [moment], user.id);
      return res;
    });
  }

  /** null = hợp lệ; còn lại là lý do từ chối (hiện thẳng cho người dùng). */
  private checkMedia(
    type: MomentMediaType,
    r: MediaResourceInfo,
  ): string | null {
    const format = r.format.toLowerCase();
    if (type === MomentMediaType.Video) {
      if (!MOMENT_LIMITS.videoFormats.includes(format)) {
        return 'Video phải là mp4, mov hoặc webm';
      }
      if (r.bytes > MOMENT_LIMITS.maxVideoBytes) {
        return `Video tối đa ${MOMENT_LIMITS.maxVideoBytes / MB} MB`;
      }
      if (r.duration === null) {
        return 'Không đọc được thời lượng video, hãy thử video khác';
      }
      if (r.duration > MOMENT_LIMITS.maxVideoSeconds) {
        return `Video dài hơn ${MOMENT_LIMITS.maxVideoSeconds} giây`;
      }
      return null;
    }
    if (!MOMENT_LIMITS.imageFormats.includes(format)) {
      return 'Ảnh phải là jpg, png, webp, gif hoặc heic';
    }
    if (r.bytes > MOMENT_LIMITS.maxImageBytes) {
      return `Ảnh tối đa ${MOMENT_LIMITS.maxImageBytes / MB} MB`;
    }
    return null;
  }

  /** Xóa thật (cascade moment_artworks), rồi xóa file trên Cloudinary sau khi transaction xong. */
  async remove(user: AuthUser, id: string): Promise<void> {
    const moment = await this.dataSource.transaction(async (m) => {
      const x = await m.findOne(Moment, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!x) throw new NotFoundException('Không tìm thấy moment');
      if (x.userId !== user.id) {
        throw new ForbiddenException('Bạn chỉ xóa được moment của mình');
      }
      await m.delete(Moment, { id });
      return x;
    });
    try {
      await this.cloudinary.destroy([moment.mediaPublicId], moment.mediaType);
    } catch (err) {
      this.logger.warn(
        `Không xóa được file của moment ${id}: ${(err as Error).message}`,
      );
    }
  }

  /** Moment của chính mình: đang hiển thị (còn hạn) hoặc đã hết hạn. Mới nhất trước. */
  async listMine(
    user: AuthUser,
    q: MyMomentsQueryDto,
  ): Promise<Page<MomentResponse>> {
    const qb = this.dataSource
      .getRepository(Moment)
      .createQueryBuilder('x')
      .where('x.user_id = :uid', { uid: user.id });
    if (q.status === 'expired') {
      qb.andWhere('(x.expires_at <= now() OR x.is_archived)');
    } else {
      qb.andWhere('x.expires_at > now() AND NOT x.is_archived');
    }
    const [rows, total] = await qb
      .orderBy('x.created_at', 'DESC')
      .addOrderBy('x.id', 'DESC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    const items = await this.mapper.toResponses(
      this.dataSource.manager,
      rows,
      user.id,
    );
    return toPage(items, total, q);
  }
}
