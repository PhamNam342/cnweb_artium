import { AuthUser, Page, toPage } from '@app/common';
import { ArtworkSnapshotPayload, CatalogEvents } from '@app/contracts';
import { DomainEvent, OutboxService } from '@app/database';
import { CloudinaryService } from '@app/storage';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Brackets,
  DataSource,
  EntityManager,
  In,
  MoreThan,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import type {
  AdminArtworksQueryDto,
  ModerateArtworkDto,
} from '../admin/admin-artworks.dto';
import { ArtworkFolder } from '../folders/artwork-folder.entity';
import { SellerSummary } from '../sellers/seller-summary.entity';
import { ArtworkTag } from '../tags/entities/artwork-tag.entity';
import { Tag } from '../tags/entities/tag.entity';
import { ArtworkMapper, ArtworkResponse } from './artwork.mapper';
import {
  isPublic,
  PUBLIC_STATUSES,
  publishProblems,
  syncSoldOut,
  VISIBLE_SQL,
} from './artwork-rules';
import {
  ArtworkSort,
  ArtworkStatsResponse,
  SIZE_BUCKETS,
  InventoryQueryDto,
  PublicArtworkQueryDto,
} from './dto/artwork-query.dto';
import {
  ArtworkImageInputDto,
  ArtworkInputDto,
  BulkAction,
  BulkArtworkDto,
  CreateArtworkDto,
  UpdateArtworkDto,
} from './dto/artwork.dto';
import { ArtworkImage } from './entities/artwork-image.entity';
import {
  ArtworkReservation,
  ReservationStatus,
} from './entities/artwork-reservation.entity';
import { Artwork } from './entities/artwork.entity';
import { ArtworkStatus, ListingType } from './entities/artwork.enums';

type ArchiveReason = NonNullable<ArtworkSnapshotPayload['reason']>;

export type AdminArtworkView = ArtworkResponse & {
  moderation: {
    hiddenAt: Date;
    reason: string | null;
    moderatedBy: string | null;
  } | null;
  /** false = tài khoản nghệ sĩ đang bị khóa. */
  sellerActive: boolean;
};

/** Số liệu toàn sàn (landing). */
export interface PlatformStats {
  artworkCount: number;
  soldCount: number;
  /** Nghệ sĩ có ít nhất 1 tác phẩm công khai. */
  artistCount: number;
  /** Giá trung bình tác phẩm đang rao bán (VND), null nếu chưa có. */
  averagePrice: number | null;
}

export interface SellerArtworkSummary {
  days: number;
  counts: {
    total: number;
    published: number;
    soldOut: number;
    drafts: number;
    hidden: number;
  };
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  viewsInPeriod: number;
  daily: { date: string; views: number }[];
  topViewed: {
    id: string;
    title: string;
    status: string;
    coverImageUrl: string | null;
    views: number;
    likes: number;
    comments: number;
  }[];
}

export interface ArtworkAdminStats {
  total: number;
  public: number;
  drafts: number;
  hidden: number;
  soldOut: number;
  newInPeriod: number;
  daily: { date: string; published: number }[];
}

/** Các field đơn giản copy thẳng từ DTO sang entity. */
const SCALAR_FIELDS = [
  'title',
  'description',
  'creatorName',
  'creationYear',
  'edition',
  'medium',
  'widthCm',
  'heightCm',
  'depthCm',
  'dimensionUnit',
  'weightKg',
  'weightUnit',
  'isFramed',
  'listingType',
  'price',
  'allowOffers',
  'shipping',
  'saleRecord',
] as const;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class ArtworksService {
  readonly mapper: ArtworkMapper;

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Artwork) private readonly artworks: Repository<Artwork>,
    private readonly outbox: OutboxService,
    private readonly cloudinary: CloudinaryService,
  ) {
    this.mapper = new ArtworkMapper(cloudinary);
  }

  // ───────────────────────────── Seller: ghi ─────────────────────────────

  async create(
    user: AuthUser,
    dto: CreateArtworkDto,
  ): Promise<ArtworkResponse> {
    const id = await this.dataSource.transaction(async (m) => {
      const a = m.create(Artwork, {
        sellerId: user.id,
        status: ArtworkStatus.Draft,
        listingType: dto.listingType ?? ListingType.ForSale,
        quantityTotal: dto.quantityTotal ?? 1,
        quantityAvailable: dto.quantityTotal ?? 1,
      });
      this.applyFields(a, dto);
      // Mặc định tác giả là chính nghệ sĩ (gallery có thể ghi tên họa sĩ khác)
      if (!a.creatorName) {
        const seller = await m.findOne(SellerSummary, {
          where: { sellerId: user.id },
        });
        a.creatorName = seller?.displayName ?? null;
      }
      await this.assertFolder(m, user.id, dto.folderId);
      const saved = await m.save(a);
      if (dto.tagIds) await this.setTags(m, user.id, saved.id, dto.tagIds);
      if (dto.images?.length)
        await this.writeImages(m, user.id, saved.id, dto.images, []);
      return saved.id;
    });
    return this.getMine(user, id);
  }

  async update(
    user: AuthUser,
    id: string,
    dto: UpdateArtworkDto,
  ): Promise<ArtworkResponse> {
    await this.dataSource.transaction(async (m) => {
      const a = await this.lockOwned(m, user, id);
      if (a.status === ArtworkStatus.Archived) {
        throw new BadRequestException(
          'Tác phẩm đã lưu trữ — khôi phục trước khi sửa',
        );
      }
      const wasPublic = isPublic(a.status);

      this.applyFields(a, dto);
      if (dto.quantityTotal !== undefined)
        this.changeQuantity(a, dto.quantityTotal);
      if (dto.folderId !== undefined) {
        await this.assertFolder(m, user.id, dto.folderId);
        a.folderId = dto.folderId;
      }
      if (wasPublic) {
        const images = await m.count(ArtworkImage, {
          where: { artworkId: id },
        });
        this.assertPublishable(a, images);
        syncSoldOut(a);
      }
      await m.save(a);
      if (dto.tagIds) await this.setTags(m, user.id, id, dto.tagIds);
      if (wasPublic) await this.emit(m, a, CatalogEvents.ArtworkUpdated);
    });
    return this.getMine(user, id);
  }

  /**
   * Thay toàn bộ danh sách ảnh (thứ tự mảng = vị trí, phần tử đầu là ảnh bìa).
   * Ảnh đã có giữ nguyên theo publicId; ảnh mới phải kèm chữ ký Cloudinary.
   * Ảnh bị bỏ ra sẽ bị xóa khỏi Cloudinary sau khi commit.
   */
  async replaceImages(
    user: AuthUser,
    id: string,
    images: ArtworkImageInputDto[],
  ): Promise<ArtworkResponse> {
    const removed = await this.dataSource.transaction(async (m) => {
      const a = await this.lockOwned(m, user, id);
      if (isPublic(a.status) && images.length === 0) {
        throw new UnprocessableEntityException({
          message: 'Tác phẩm đang hiển thị cần ít nhất 1 ảnh',
          errors: ['Tác phẩm cần ít nhất 1 ảnh'],
        });
      }
      const existing = await m.find(ArtworkImage, { where: { artworkId: id } });
      const gone = await this.writeImages(m, user.id, id, images, existing);
      if (isPublic(a.status)) {
        a.updatedAt = new Date();
        await m.save(a);
        await this.emit(m, a, CatalogEvents.ArtworkUpdated);
      }
      return gone;
    });
    await this.cloudinary.destroy(removed);
    return this.getMine(user, id);
  }

  async publish(user: AuthUser, id: string): Promise<ArtworkResponse> {
    if (!user.emailVerified) {
      throw new ForbiddenException(
        'Cần xác minh email trước khi đăng tác phẩm',
      );
    }
    await this.dataSource.transaction(async (m) => {
      const a = await this.lockOwned(m, user, id);
      this.assertNotModerated(a);
      if (isPublic(a.status)) return;
      const images = await m.count(ArtworkImage, { where: { artworkId: id } });
      this.assertPublishable(a, images);
      a.status = ArtworkStatus.Published;
      a.publishedAt ??= new Date();
      syncSoldOut(a);
      await m.save(a);
      await this.emit(m, a, CatalogEvents.ArtworkPublished);
    });
    return this.getMine(user, id);
  }

  /** Gỡ khỏi công khai → bản nháp. */
  async unpublish(user: AuthUser, id: string): Promise<ArtworkResponse> {
    await this.dataSource.transaction((m) =>
      this.transition(m, user, id, ArtworkStatus.Draft, 'unpublished'),
    );
    return this.getMine(user, id);
  }

  async archive(user: AuthUser, id: string): Promise<ArtworkResponse> {
    await this.dataSource.transaction((m) =>
      this.transition(m, user, id, ArtworkStatus.Archived, 'archived'),
    );
    return this.getMine(user, id);
  }

  /** Khôi phục từ lưu trữ → bản nháp. */
  async restore(user: AuthUser, id: string): Promise<ArtworkResponse> {
    await this.dataSource.transaction(async (m) => {
      const a = await this.lockOwned(m, user, id);
      if (a.status !== ArtworkStatus.Archived) return;
      a.status = ArtworkStatus.Draft;
      await m.save(a);
    });
    return this.getMine(user, id);
  }

  /**
   * Xóa mềm (giữ lại để đối chiếu đơn hàng cũ). Tác phẩm đang có người giữ chỗ thanh toán
   * thì không xóa được — FK reservation RESTRICT chỉ chặn xóa cứng nên kiểm tra ở đây.
   */
  async remove(user: AuthUser, id: string): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const a = await this.lockOwned(m, user, id);
      const pending = await m.exists(ArtworkReservation, {
        where: {
          artworkId: id,
          status: ReservationStatus.Active,
          expiresAt: MoreThan(new Date()),
        },
      });
      if (pending) {
        throw new BadRequestException(
          'Tác phẩm đang có đơn chờ thanh toán, chưa thể xóa',
        );
      }
      if (isPublic(a.status))
        await this.emit(m, a, CatalogEvents.ArtworkArchived, 'deleted');
      await m.softRemove(a);
    });
  }

  async bulk(
    user: AuthUser,
    dto: BulkArtworkDto,
  ): Promise<{ updated: number }> {
    return this.dataSource.transaction(async (m) => {
      const list = await m
        .createQueryBuilder(Artwork, 'a')
        .setLock('pessimistic_write')
        .where('a.id IN (:...ids) AND a.seller_id = :sid', {
          ids: dto.ids,
          sid: user.id,
        })
        .getMany();
      if (list.length !== dto.ids.length)
        throw new NotFoundException('Có tác phẩm không tồn tại');

      if (dto.action === BulkAction.Move) {
        const folderId = dto.folderId ?? null;
        await this.assertFolder(m, user.id, folderId);
        await m.update(Artwork, { id: In(dto.ids) }, { folderId });
        return { updated: list.length };
      }
      const target =
        dto.action === BulkAction.Archive
          ? ArtworkStatus.Archived
          : ArtworkStatus.Draft;
      const reason: ArchiveReason =
        dto.action === BulkAction.Archive ? 'archived' : 'unpublished';
      let updated = 0;
      for (const a of list) {
        if (a.status === target) continue;
        if (target === ArtworkStatus.Draft && !isPublic(a.status)) continue;
        await this.applyTransition(m, a, target, reason);
        updated++;
      }
      return { updated };
    });
  }

  // ───────────────────────────── Đọc ─────────────────────────────

  async getMine(user: AuthUser, id: string): Promise<ArtworkResponse> {
    const a = await this.artworks.findOne({ where: { id, sellerId: user.id } });
    if (!a) throw new NotFoundException('Không tìm thấy tác phẩm');
    const [res] = await this.hydrate([a], true);
    return res;
  }

  async listMine(
    user: AuthUser,
    q: InventoryQueryDto,
  ): Promise<Page<ArtworkResponse> & { counts: Record<string, number> }> {
    const qb = this.artworks
      .createQueryBuilder('a')
      .where('a.seller_id = :sid', { sid: user.id });
    if (!q.status)
      qb.andWhere('a.status <> :arch', { arch: ArtworkStatus.Archived });
    else if (q.status !== 'all')
      qb.andWhere('a.status = :st', { st: q.status });
    if (q.folderId === 'none') qb.andWhere('a.folder_id IS NULL');
    else if (q.folderId) qb.andWhere('a.folder_id = :fid', { fid: q.folderId });
    if (q.tagId) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM artwork_tags t WHERE t.artwork_id = a.id AND t.tag_id = :tid)',
        { tid: q.tagId },
      );
    }
    this.applyCommonFilters(qb, q.q, q.listingType);
    this.applySort(qb, q.sort);
    const [rows, total] = await qb
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();

    // Số lượng theo trạng thái cho các tab: theo thư mục đang xem (không phụ thuộc tab đang chọn)
    const countQb = this.artworks
      .createQueryBuilder('a')
      .select('a.status', 'status')
      .addSelect('COUNT(*)', 'n')
      .where('a.seller_id = :sid', { sid: user.id });
    if (q.folderId === 'none') countQb.andWhere('a.folder_id IS NULL');
    else if (q.folderId)
      countQb.andWhere('a.folder_id = :fid', { fid: q.folderId });
    const countRows: { status: string; n: string }[] = await countQb
      .groupBy('a.status')
      .getRawMany();
    const counts: Record<string, number> = Object.fromEntries(
      Object.values(ArtworkStatus).map((s) => [s, 0]),
    );
    for (const r of countRows) counts[r.status] = Number(r.n);

    return { ...toPage(await this.hydrate(rows, true), total, q), counts };
  }

  /** Chi tiết công khai. Chủ tác phẩm xem được cả bản nháp của mình (để xem trước). */
  async getPublic(id: string, viewer?: AuthUser): Promise<ArtworkResponse> {
    const a = await this.artworks.findOne({ where: { id } });
    const isOwner = !!viewer && a?.sellerId === viewer.id;
    if (!a || (!isOwner && !(await this.isVisible(a)))) {
      throw new NotFoundException('Không tìm thấy tác phẩm');
    }
    if (!isOwner) await this.countView(a);
    const [res] = await this.hydrate([a], isOwner);
    return res;
  }

  /** Tổng hợp số liệu công khai của một nghệ sĩ bằng 1 câu SQL, không tải danh sách tác phẩm. */
  async platformStats(): Promise<PlatformStats> {
    const [row] = await this.dataSource.query<
      { artworks: number; sold: number; artists: number; avg: string | null }[]
    >(
      `SELECT COUNT(*)::int AS artworks,
              COUNT(*) FILTER (WHERE a.status = 'sold_out' OR a.listing_type = 'sold')::int AS sold,
              COUNT(DISTINCT a.seller_id)::int AS artists,
              round(avg(a.price) FILTER (WHERE a.listing_type = 'for_sale' AND a.price > 0)) AS avg
         FROM artworks a
        WHERE a.status = ANY($1) AND a.deleted_at IS NULL AND ${VISIBLE_SQL('a')}`,
      [PUBLIC_STATUSES],
    );
    return {
      artworkCount: row.artworks,
      soldCount: row.sold,
      artistCount: row.artists,
      averagePrice: row.avg === null ? null : Number(row.avg),
    };
  }

  async publicStats(sellerSlug: string): Promise<ArtworkStatsResponse> {
    const [row] = await this.dataSource.query<ArtworkStatsResponse[]>(
      `SELECT
         COUNT(*)::int AS "artworkCount",
         COUNT(*) FILTER (WHERE a.status = 'sold_out' OR a.listing_type = 'sold')::int AS "soldCount",
         COALESCE(SUM(a.like_count), 0)::int AS "likeCount",
         COALESCE(SUM(a.comment_count), 0)::int AS "commentCount"
       FROM artworks a
       JOIN seller_summaries s ON s.seller_id = a.seller_id
       WHERE s.slug = $1
         AND a.status = ANY($2)
         AND a.deleted_at IS NULL
         AND ${VISIBLE_SQL('a')}`,
      [sellerSlug, PUBLIC_STATUSES],
    );
    return (
      row ?? { artworkCount: 0, soldCount: 0, likeCount: 0, commentCount: 0 }
    );
  }

  async listPublic(q: PublicArtworkQueryDto): Promise<Page<ArtworkResponse>> {
    const qb = this.artworks
      .createQueryBuilder('a')
      .where('a.status IN (:...pub)', { pub: PUBLIC_STATUSES })
      .andWhere(VISIBLE_SQL('a'));
    if (q.sellerId) qb.andWhere('a.seller_id = :sid', { sid: q.sellerId });
    if (q.sellerSlug) {
      qb.andWhere(
        'a.seller_id = (SELECT s.seller_id FROM seller_summaries s WHERE s.slug = :slug)',
        { slug: q.sellerSlug },
      );
    }
    if (q.tag) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM artwork_tags at JOIN tags t ON t.id = at.tag_id
                 WHERE at.artwork_id = a.id AND t.slug = :tag)`,
        { tag: q.tag },
      );
    }
    if (q.tags?.length) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM artwork_tags at2 JOIN tags t2 ON t2.id = at2.tag_id
                 WHERE at2.artwork_id = a.id AND t2.slug IN (:...tags))`,
        { tags: q.tags },
      );
    }
    if (q.minPrice !== undefined)
      qb.andWhere('a.price >= :minPrice', { minPrice: q.minPrice });
    if (q.maxPrice !== undefined)
      qb.andWhere('a.price <= :maxPrice', { maxPrice: q.maxPrice });
    if (q.orientation) {
      const ratio = 'a.width_cm / NULLIF(a.height_cm, 0)';
      qb.andWhere('a.width_cm > 0 AND a.height_cm > 0');
      if (q.orientation === 'square')
        qb.andWhere(`${ratio} BETWEEN 0.95 AND 1.05`);
      else if (q.orientation === 'landscape') qb.andWhere(`${ratio} > 1.05`);
      else qb.andWhere(`${ratio} < 0.95`);
    }
    if (q.size) {
      const [lo, hi] = SIZE_BUCKETS[q.size];
      const longest = 'GREATEST(a.width_cm, a.height_cm)';
      qb.andWhere(`${longest} >= :sizeLo`, { sizeLo: lo });
      if (hi !== null) qb.andWhere(`${longest} < :sizeHi`, { sizeHi: hi });
    }
    this.applyCommonFilters(qb, q.q, q.listingType);
    this.applySort(qb, q.sort === 'updated' ? 'newest' : q.sort, true);
    const [rows, total] = await qb
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    return toPage(await this.hydrate(rows, false), total, q);
  }

  // ───────────────────────────── Nội bộ ─────────────────────────────

  private applyFields(a: Artwork, dto: Partial<ArtworkInputDto>): void {
    for (const key of SCALAR_FIELDS) {
      const v = dto[key];
      if (v !== undefined) (a as unknown as Record<string, unknown>)[key] = v;
    }
    if (typeof a.description === 'string' && !a.description.trim())
      a.description = null;
    if (dto.folderId !== undefined) a.folderId = dto.folderId;
    if (
      a.listingType === ListingType.DisplayOnly ||
      a.listingType === ListingType.Sold
    ) {
      a.price = null;
      a.allowOffers = false;
    }
    if (a.listingType !== ListingType.Sold) {
      a.saleRecord = null;
    } else if (a.saleRecord) {
      if (
        a.saleRecord.soldAt &&
        a.saleRecord.soldAt > new Date().toISOString().slice(0, 10)
      ) {
        throw new BadRequestException('Ngày bán không được ở tương lai');
      }
      a.saleRecord = {
        collectorName: a.saleRecord.collectorName || null,
        showOnProfile: a.saleRecord.showOnProfile,
        soldPrice: a.saleRecord.soldPrice ?? null,
        soldAt: a.saleRecord.soldAt ?? null,
      };
    }
  }

  /** Đổi tổng số lượng, giữ nguyên phần đã bán / đang giữ chỗ (total − available). */
  private changeQuantity(a: Artwork, total: number): void {
    const held = a.quantityTotal - a.quantityAvailable;
    if (total < held) {
      throw new BadRequestException(
        `Đã bán hoặc đang giữ chỗ ${held} bản — số lượng tối thiểu là ${held}`,
      );
    }
    a.quantityTotal = total;
    a.quantityAvailable = total - held;
  }

  private assertPublishable(a: Artwork, imageCount: number): void {
    const errors = publishProblems(a, imageCount);
    if (errors.length) {
      throw new UnprocessableEntityException({ message: errors[0], errors });
    }
  }

  /* ------------------------------------------------------------ thống kê của nghệ sĩ */

  /** +1 lượt xem (tổng + theo ngày giờ Việt Nam). */
  private async countView(a: Artwork): Promise<void> {
    await this.dataSource.query(
      `WITH v AS (
         INSERT INTO artwork_view_days (artwork_id, day, seller_id, views)
         VALUES ($1, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, $2, 1)
         ON CONFLICT (artwork_id, day) DO UPDATE SET views = artwork_view_days.views + 1
         RETURNING 1)
       UPDATE artworks SET view_count = view_count + 1 WHERE id = $1`,
      [a.id, a.sellerId],
    );
    a.viewCount += 1;
  }

  /** Trang Summary: số tác phẩm theo trạng thái, lượt xem theo ngày, tác phẩm được xem nhiều nhất. */
  async sellerSummary(
    user: AuthUser,
    days = 30,
  ): Promise<SellerArtworkSummary> {
    const [c] = await this.dataSource.query<
      {
        total: number;
        published: number;
        sold_out: number;
        drafts: number;
        hidden: number;
        views: number;
        likes: number;
        comments: number;
      }[]
    >(
      `SELECT count(*) FILTER (WHERE status <> 'archived')::int AS total,
              count(*) FILTER (WHERE status = 'published')::int AS published,
              count(*) FILTER (WHERE status = 'sold_out')::int AS sold_out,
              count(*) FILTER (WHERE status = 'draft')::int AS drafts,
              count(*) FILTER (WHERE moderation_hidden_at IS NOT NULL)::int AS hidden,
              COALESCE(SUM(view_count), 0)::int AS views,
              COALESCE(SUM(like_count), 0)::int AS likes,
              COALESCE(SUM(comment_count), 0)::int AS comments
         FROM artworks WHERE seller_id = $1 AND deleted_at IS NULL`,
      [user.id],
    );
    const daily = await this.dataSource.query<
      { date: string; views: number }[]
    >(
      `SELECT to_char(g.d, 'YYYY-MM-DD') AS date, COALESCE(SUM(v.views), 0)::int AS views
         FROM generate_series(
                (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($2::int - 1),
                (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                interval '1 day') AS g(d)
         LEFT JOIN artwork_view_days v ON v.seller_id = $1 AND v.day = g.d
        GROUP BY g.d ORDER BY g.d`,
      [user.id, days],
    );
    const topRows = await this.dataSource.query<
      { artwork_id: string; views: number }[]
    >(
      `SELECT v.artwork_id, SUM(v.views)::int AS views
         FROM artwork_view_days v JOIN artworks a ON a.id = v.artwork_id AND a.deleted_at IS NULL
        WHERE v.seller_id = $1
          AND v.day >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($2::int - 1)
        GROUP BY v.artwork_id ORDER BY views DESC LIMIT 5`,
      [user.id, days],
    );
    const rows = topRows.length
      ? await this.artworks.find({
          where: { id: In(topRows.map((r) => r.artwork_id)) },
        })
      : [];
    const views = await this.hydrate(rows, true);
    const byId = new Map(views.map((v) => [v.id, v]));
    return {
      days,
      counts: {
        total: c.total,
        published: c.published,
        soldOut: c.sold_out,
        drafts: c.drafts,
        hidden: c.hidden,
      },
      totalViews: c.views,
      totalLikes: c.likes,
      totalComments: c.comments,
      viewsInPeriod: daily.reduce((n, d) => n + d.views, 0),
      daily,
      topViewed: topRows
        .filter((r) => byId.has(r.artwork_id))
        .map((r) => {
          const a = byId.get(r.artwork_id)!;
          return {
            id: a.id,
            title: a.title,
            status: a.status,
            coverImageUrl: a.coverImage?.thumbUrl ?? null,
            views: r.views,
            likes: a.likeCount,
            comments: a.commentCount,
          };
        }),
    };
  }

  /* ------------------------------------------------------------ quản trị */

  /** Danh sách cho trang kiểm duyệt: mọi tác phẩm chưa xóa (kể cả nháp), mới cập nhật trước. */
  async adminList(q: AdminArtworksQueryDto): Promise<Page<AdminArtworkView>> {
    const qb = this.artworks
      .createQueryBuilder('a')
      .orderBy('a.updatedAt', 'DESC')
      .addOrderBy('a.id', 'ASC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize);
    if (q.status) qb.andWhere('a.status = :st', { st: q.status });
    if (q.sellerId) qb.andWhere('a.seller_id = :sid', { sid: q.sellerId });
    if (q.moderation === 'hidden')
      qb.andWhere('a.moderation_hidden_at IS NOT NULL');
    if (q.moderation === 'visible')
      qb.andWhere('a.moderation_hidden_at IS NULL');
    if (q.q) {
      qb.andWhere(
        `(a.title ILIKE :q OR a.creator_name ILIKE :q OR EXISTS (
           SELECT 1 FROM seller_summaries s WHERE s.seller_id = a.seller_id
              AND (s.display_name ILIKE :q OR s.slug ILIKE :q)))`,
        { q: `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` },
      );
    }
    const [rows, total] = await qb.getManyAndCount();
    return toPage(await this.adminViews(rows), total, q);
  }

  async adminGet(id: string): Promise<AdminArtworkView> {
    const a = await this.artworks.findOne({ where: { id } });
    if (!a) throw new NotFoundException('Không tìm thấy tác phẩm');
    const [v] = await this.adminViews([a]);
    return v;
  }

  /**
   * Ẩn / hiện lại tác phẩm. Ẩn: service khác nhận catalog.artwork.archived (reason=moderated)
   * => gỡ khỏi feed, không mua được. Hiện lại: catalog.artwork.updated với status thật.
   */
  async moderate(
    admin: AuthUser,
    id: string,
    dto: ModerateArtworkDto,
  ): Promise<AdminArtworkView> {
    if (dto.hidden && !dto.reason) {
      throw new BadRequestException('Nhập lý do ẩn tác phẩm');
    }
    await this.dataSource.transaction(async (m) => {
      const a = await m.findOne(Artwork, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a) throw new NotFoundException('Không tìm thấy tác phẩm');
      if (dto.hidden) {
        a.moderationHiddenAt ??= new Date();
        a.moderationReason = dto.reason ?? null;
        a.moderatedBy = admin.id;
        await m.save(a);
        if (isPublic(a.status)) {
          await this.emit(m, a, CatalogEvents.ArtworkArchived, 'moderated');
        }
      } else if (a.moderationHiddenAt) {
        a.moderationHiddenAt = null;
        a.moderationReason = null;
        a.moderatedBy = admin.id;
        await m.save(a);
        if (isPublic(a.status)) {
          await this.emit(m, a, CatalogEvents.ArtworkUpdated);
        }
      }
    });
    return this.adminGet(id);
  }

  async adminStats(days = 30): Promise<ArtworkAdminStats> {
    const [row] = await this.dataSource.query<
      {
        total: number;
        public_count: number;
        drafts: number;
        hidden: number;
        new_in_period: number;
        sold_out: number;
      }[]
    >(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE status = ANY($2) AND moderation_hidden_at IS NULL)::int AS public_count,
              count(*) FILTER (WHERE status = 'draft')::int AS drafts,
              count(*) FILTER (WHERE moderation_hidden_at IS NOT NULL)::int AS hidden,
              count(*) FILTER (WHERE published_at >= now() - make_interval(days => $1))::int AS new_in_period,
              count(*) FILTER (WHERE status = 'sold_out')::int AS sold_out
         FROM artworks WHERE deleted_at IS NULL`,
      [days, PUBLIC_STATUSES],
    );
    const daily = await this.dataSource.query<
      { date: string; published: number }[]
    >(
      `SELECT to_char(d, 'YYYY-MM-DD') AS date,
              (SELECT count(*)::int FROM artworks a
                WHERE a.deleted_at IS NULL AND a.published_at IS NOT NULL
                  AND (a.published_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = d) AS published
         FROM generate_series(
                (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::int - 1),
                (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                interval '1 day') AS g(d)
        ORDER BY d`,
      [days],
    );
    return {
      total: row.total,
      public: row.public_count,
      drafts: row.drafts,
      hidden: row.hidden,
      soldOut: row.sold_out,
      newInPeriod: row.new_in_period,
      daily,
    };
  }

  private async adminViews(rows: Artwork[]): Promise<AdminArtworkView[]> {
    const views = await this.hydrate(rows, false);
    const inactive = new Set(
      (
        await this.dataSource.query<{ seller_id: string }[]>(
          `SELECT seller_id FROM seller_summaries WHERE seller_id = ANY($1) AND NOT is_active`,
          [rows.map((r) => r.sellerId)],
        )
      ).map((r) => r.seller_id),
    );
    return views.map((v, i) => {
      const a = rows[i];
      return {
        ...v,
        // Hỏi giá: admin vẫn thấy giá nội bộ
        price: a.price,
        moderation: a.moderationHiddenAt
          ? {
              hiddenAt: a.moderationHiddenAt,
              reason: a.moderationReason,
              moderatedBy: a.moderatedBy,
            }
          : null,
        sellerActive: !inactive.has(a.sellerId),
      };
    });
  }

  /** Công khai = status công khai + không bị ẩn + nghệ sĩ không bị khóa. */
  private async isVisible(a: Artwork): Promise<boolean> {
    if (!isPublic(a.status) || a.moderationHiddenAt) return false;
    const [row] = await this.dataSource.query<{ inactive: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM seller_summaries WHERE seller_id = $1 AND NOT is_active) AS inactive`,
      [a.sellerId],
    );
    return !row?.inactive;
  }

  private assertNotModerated(a: Artwork): void {
    if (a.moderationHiddenAt) {
      throw new ForbiddenException(
        `Tác phẩm đang bị quản trị viên ẩn${a.moderationReason ? `: ${a.moderationReason}` : ''}`,
      );
    }
  }

  private async lockOwned(
    m: EntityManager,
    user: AuthUser,
    id: string,
  ): Promise<Artwork> {
    const a = await m.findOne(Artwork, {
      where: { id, sellerId: user.id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!a) throw new NotFoundException('Không tìm thấy tác phẩm');
    return a;
  }

  private async transition(
    m: EntityManager,
    user: AuthUser,
    id: string,
    target: ArtworkStatus,
    reason: ArchiveReason,
  ): Promise<void> {
    const a = await this.lockOwned(m, user, id);
    if (a.status === target) return;
    await this.applyTransition(m, a, target, reason);
  }

  private async applyTransition(
    m: EntityManager,
    a: Artwork,
    target: ArtworkStatus,
    reason: ArchiveReason,
  ): Promise<void> {
    const wasPublic = isPublic(a.status);
    a.status = target;
    await m.save(a);
    if (wasPublic) await this.emit(m, a, CatalogEvents.ArtworkArchived, reason);
  }

  private async assertFolder(
    m: EntityManager,
    sellerId: string,
    folderId?: string | null,
  ) {
    if (!folderId) return;
    const ok = await m.exists(ArtworkFolder, {
      where: { id: folderId, sellerId },
    });
    if (!ok) throw new BadRequestException('Thư mục không tồn tại');
  }

  /** Chỉ được gắn tag hệ thống hoặc tag do chính seller tạo. */
  private async setTags(
    m: EntityManager,
    sellerId: string,
    artworkId: string,
    tagIds: string[],
  ) {
    if (tagIds.length) {
      const n = await m
        .createQueryBuilder(Tag, 't')
        .where('t.id IN (:...ids)', { ids: tagIds })
        .andWhere('(t.seller_id IS NULL OR t.seller_id = :sid)', {
          sid: sellerId,
        })
        .getCount();
      if (n !== tagIds.length)
        throw new BadRequestException('Có tag không hợp lệ');
    }
    await m.delete(ArtworkTag, { artworkId });
    if (tagIds.length) {
      await m.insert(
        ArtworkTag,
        tagIds.map((tagId) => ({ artworkId, tagId })),
      );
    }
  }

  /**
   * Ghi danh sách ảnh theo thứ tự. Trả về publicId các ảnh bị bỏ để xóa trên Cloudinary.
   * Ảnh mới: publicId phải nằm trong thư mục của seller (server đã cấp khi ký) + chữ ký hợp lệ.
   */
  private async writeImages(
    m: EntityManager,
    sellerId: string,
    artworkId: string,
    input: ArtworkImageInputDto[],
    existing: ArtworkImage[],
  ): Promise<string[]> {
    const ids = input.map((i) => i.publicId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Ảnh bị trùng');

    const byId = new Map(existing.map((e) => [e.publicId, e]));
    const folder = `${this.cloudinary.folderFor('artworks', sellerId)}/`;
    const fresh: Partial<ArtworkImage>[] = [];
    const keep: ArtworkImage[] = [];

    input.forEach((img, position) => {
      const old = byId.get(img.publicId);
      if (old) {
        old.position = position;
        keep.push(old);
        return;
      }
      const complete =
        img.version &&
        img.signature &&
        img.format &&
        img.width &&
        img.height &&
        img.bytes;
      if (!complete)
        throw new BadRequestException(
          `Thiếu thông tin ảnh mới ${img.publicId}`,
        );
      if (!img.publicId.startsWith(folder))
        throw new BadRequestException('Ảnh không thuộc tài khoản của bạn');
      if (
        !this.cloudinary.verifyUploadResult(
          img.publicId,
          img.version!,
          img.signature!,
        )
      ) {
        throw new BadRequestException('Chữ ký ảnh không hợp lệ');
      }
      fresh.push({
        artworkId,
        publicId: img.publicId,
        version: img.version!,
        format: img.format!,
        width: img.width!,
        height: img.height!,
        bytes: img.bytes!,
        position,
      });
    });

    const gone = existing.filter((e) => !keep.includes(e));
    if (gone.length)
      await m.delete(ArtworkImage, { id: In(gone.map((g) => g.id)) });
    if (keep.length) await m.save(ArtworkImage, keep);
    if (fresh.length) {
      // Ảnh đã gắn vào tác phẩm khác (kể cả của chính seller) → unique index báo lỗi
      const taken = await m.exists(ArtworkImage, {
        where: { publicId: In(fresh.map((f) => f.publicId!)) },
      });
      if (taken)
        throw new BadRequestException('Ảnh đã được dùng cho tác phẩm khác');
      await m.insert(ArtworkImage, fresh);
    }
    return gone.map((g) => g.publicId);
  }

  private applyCommonFilters(
    qb: SelectQueryBuilder<Artwork>,
    q?: string,
    listingType?: ListingType,
  ) {
    if (q) {
      qb.andWhere(
        new Brackets((w) =>
          w
            .where("a.title ILIKE :q ESCAPE '\\'", { q: `%${escapeLike(q)}%` })
            .orWhere("a.creator_name ILIKE :q ESCAPE '\\'"),
        ),
      );
    }
    if (listingType) qb.andWhere('a.listing_type = :lt', { lt: listingType });
  }

  private applySort(
    qb: SelectQueryBuilder<Artwork>,
    sort: ArtworkSort,
    byPublished = false,
  ) {
    const created = byPublished ? 'a.publishedAt' : 'a.createdAt';
    switch (sort) {
      case 'oldest':
        qb.orderBy(created, 'ASC');
        break;
      case 'updated':
        qb.orderBy('a.updatedAt', 'DESC');
        break;
      case 'title':
        qb.orderBy('a.title', 'ASC');
        break;
      case 'price_asc':
        qb.orderBy('a.price', 'ASC', 'NULLS LAST');
        break;
      case 'price_desc':
        qb.orderBy('a.price', 'DESC', 'NULLS LAST');
        break;
      case 'popular':
        qb.orderBy('a.likeCount', 'DESC')
          .addOrderBy('a.commentCount', 'DESC')
          .addOrderBy(created, 'DESC');
        break;
      default:
        qb.orderBy(created, 'DESC');
    }
    qb.addOrderBy('a.id', 'ASC'); // thứ tự ổn định khi phân trang
  }

  /** Nạp ảnh, tag, seller cho một trang kết quả bằng 3 truy vấn (tránh N+1). */
  private async hydrate(
    rows: Artwork[],
    isOwner: boolean,
  ): Promise<ArtworkResponse[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const m = this.dataSource.manager;
    const [images, links, sellers] = await Promise.all([
      m.find(ArtworkImage, {
        where: { artworkId: In(ids) },
        order: { position: 'ASC' },
      }),
      m.find(ArtworkTag, {
        where: { artworkId: In(ids) },
        relations: { tag: true },
      }),
      m.find(SellerSummary, {
        where: { sellerId: In([...new Set(rows.map((r) => r.sellerId))]) },
      }),
    ]);
    const sellerById = new Map(sellers.map((s) => [s.sellerId, s]));
    return rows.map((a) =>
      this.mapper.artwork(a, {
        images: images.filter((i) => i.artworkId === a.id),
        tags: links
          .filter((l) => l.artworkId === a.id && l.tag)
          .map((l) => l.tag!)
          .sort(
            (x, y) =>
              x.category.localeCompare(y.category) ||
              x.name.localeCompare(y.name, 'vi'),
          ),
        seller: sellerById.get(a.sellerId),
        isOwner,
      }),
    );
  }

  /** Ghi event snapshot tác phẩm vào outbox (dùng cả ở ReservationsService). */
  async emit(
    m: EntityManager,
    a: Artwork,
    type: string,
    reason?: ArchiveReason,
  ): Promise<void> {
    // Đang bị ẩn: service khác chỉ được biết là "không công khai" (tránh mở bán lại khi sửa).
    if (a.moderationHiddenAt && type !== CatalogEvents.ArtworkArchived) return;
    const cover = await m.findOne(ArtworkImage, {
      where: { artworkId: a.id },
      order: { position: 'ASC' },
    });
    const event: DomainEvent<ArtworkSnapshotPayload> = {
      aggregateType: 'Artwork',
      aggregateId: a.id,
      type,
      payload: {
        artworkId: a.id,
        sellerId: a.sellerId,
        title: a.title,
        coverImageUrl: cover
          ? this.cloudinary.imageUrl(cover.publicId, cover.version, 'medium')
          : null,
        listingType: a.listingType,
        status: a.moderationHiddenAt ? ArtworkStatus.Archived : a.status,
        price: a.listingType === ListingType.Inquire ? null : a.price,
        quantityAvailable: a.quantityAvailable,
        ...(reason ? { reason } : {}),
      },
    };
    await this.outbox.enqueue(m, event);
  }
}
