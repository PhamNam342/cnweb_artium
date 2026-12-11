import type { AuthUser, Page } from '@app/common';
import { toPage, UserRole } from '@app/common';
import { OutboxService } from '@app/database';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { TokenService } from '../auth/token.service';
import { identityEvents } from '../identity-events';
import {
  SellerProfile,
  SellerVerificationStatus,
} from '../sellers/entities/seller-profile.entity';
import { SellersService } from '../sellers/sellers.service';
import { User, UserStatus } from '../users/entities/user.entity';
import { AdminAction, AdminAuditLog } from './admin-audit-log.entity';
import {
  AdminUsersQueryDto,
  AuditQueryDto,
  ReviewVerificationDto,
  SetUserRoleDto,
  SetUserStatusDto,
  VerificationQueueQueryDto,
} from './dto/admin.dto';

export interface AdminSellerBrief {
  id: string;
  slug: string;
  displayName: string;
  profileType: string;
  verificationStatus: string;
}

export interface AdminUserItem {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: string;
  status: string;
  emailVerified: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  suspendedAt: string | null;
  seller: AdminSellerBrief | null;
}

export interface AuditLogView {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  meta: Record<string, unknown>;
  createdAt: string;
  admin: { id: string; fullName: string; email: string } | null;
}

export interface AdminUserDetail extends AdminUserItem {
  phone: string | null;
  city: string | null;
  suspensionReason: string | null;
  hasPassword: boolean;
  linkedProviders: string[];
  onboardingCompleted: boolean;
  sellerProfile: VerificationItem | null;
  history: AuditLogView[];
}

export interface VerificationItem {
  profileId: string;
  userId: string;
  slug: string;
  displayName: string;
  profileType: string;
  avatarUrl: string | null;
  bio: string | null;
  location: string | null;
  socialLinks: Record<string, string>;
  websites: { title: string | null; url: string; type: string }[];
  taxCode: string | null;
  verificationStatus: string;
  verificationNote: string | null;
  verificationRequestedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  owner: { email: string; fullName: string; status: string };
}

export interface UserStats {
  total: number;
  byRole: Record<'collector' | 'seller' | 'admin', number>;
  suspended: number;
  newInPeriod: number;
  activeLast7Days: number;
  pendingVerification: number;
  /** Đăng ký mới theo ngày (giờ Việt Nam), đủ `days` ngày, kể cả ngày 0. */
  daily: { date: string; signups: number }[];
}

const TZ = 'Asia/Ho_Chi_Minh';

function iso(d: Date | null | undefined): string | null {
  return d ? new Date(d).toISOString() : null;
}

function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Quản trị người dùng (identity): danh sách / chi tiết, khóa – mở khóa, đổi vai trò,
 * hàng chờ duyệt xác minh nghệ sĩ, thống kê, nhật ký thao tác.
 *
 * Khóa tài khoản: chặn đăng nhập (auth đã kiểm tra status), thu hồi mọi refresh token,
 * phát identity.user.updated + identity.seller_profile.upserted (ownerActive=false) để
 * catalog / social ẩn nội dung công khai của người đó. Access token đang có hết hạn tự nhiên
 * (JWT_ACCESS_TTL_SECONDS, mặc định 15 phút).
 */
@Injectable()
export class AdminService {
  constructor(
    private readonly ds: DataSource,
    private readonly outbox: OutboxService,
    private readonly tokens: TokenService,
    private readonly sellers: SellersService,
  ) {}

  /* ------------------------------------------------------------ người dùng */

  async listUsers(q: AdminUsersQueryDto): Promise<Page<AdminUserItem>> {
    const qb = this.ds
      .getRepository(User)
      .createQueryBuilder('u')
      .leftJoinAndMapOne(
        'u.sellerProfile',
        SellerProfile,
        'p',
        'p.user_id = u.id',
      )
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize);
    if (q.role) qb.andWhere('u.role = :role', { role: q.role });
    if (q.status) qb.andWhere('u.status = :status', { status: q.status });
    if (q.q) {
      qb.andWhere(
        `(u.email ILIKE :q OR u.full_name ILIKE :q OR p.slug ILIKE :q OR p.display_name ILIKE :q)`,
        { q: `%${escapeLike(q.q)}%` },
      );
    }
    switch (q.sort ?? 'newest') {
      case 'oldest':
        qb.orderBy('u.createdAt', 'ASC');
        break;
      case 'last_login':
        qb.orderBy('u.lastLoginAt', 'DESC', 'NULLS LAST');
        break;
      case 'name':
        qb.orderBy('u.fullName', 'ASC');
        break;
      default:
        qb.orderBy('u.createdAt', 'DESC');
    }
    qb.addOrderBy('u.id', 'ASC');
    const [rows, total] = await qb.getManyAndCount();
    return toPage(
      rows.map((u) => this.toItem(u)),
      total,
      q,
    );
  }

  async userDetail(id: string): Promise<AdminUserDetail> {
    const u = await this.ds
      .getRepository(User)
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .leftJoinAndSelect('u.oauthAccounts', 'o')
      .leftJoinAndMapOne(
        'u.sellerProfile',
        SellerProfile,
        'p',
        'p.user_id = u.id',
      )
      .where('u.id = :id', { id })
      .getOne();
    if (!u) throw new NotFoundException('Không tìm thấy người dùng');
    const profile = u.sellerProfile
      ? await this.ds.getRepository(SellerProfile).findOne({
          where: { id: u.sellerProfile.id },
          relations: { websites: true },
        })
      : null;
    const history = await this.audit({ page: 1, pageSize: 20 }, [
      u.id,
      ...(profile ? [profile.id] : []),
    ]);
    return {
      ...this.toItem(u),
      phone: u.phone,
      city: u.city,
      suspensionReason: u.suspensionReason,
      hasPassword: Boolean(u.passwordHash),
      linkedProviders: u.oauthAccounts?.map((a) => a.provider) ?? [],
      onboardingCompleted: u.onboardingCompletedAt !== null,
      sellerProfile: profile ? this.toVerification(profile, u) : null,
      history: history.items,
    };
  }

  async setStatus(
    admin: AuthUser,
    id: string,
    dto: SetUserStatusDto,
  ): Promise<AdminUserDetail> {
    if (id === admin.id) {
      throw new BadRequestException('Không thể tự khóa tài khoản của mình');
    }
    if (dto.status === UserStatus.Suspended && !dto.reason) {
      throw new BadRequestException('Nhập lý do khóa tài khoản');
    }
    await this.ds.transaction(async (m) => {
      const u = await this.lockUser(m, id);
      if (u.status === dto.status) return;
      if (dto.status === UserStatus.Suspended && u.role === UserRole.Admin) {
        throw new BadRequestException(
          'Không thể khóa quản trị viên — hãy đổi vai trò trước',
        );
      }
      const suspend = dto.status === UserStatus.Suspended;
      u.status = dto.status;
      u.suspendedAt = suspend ? new Date() : null;
      u.suspensionReason = suspend ? (dto.reason ?? null) : null;
      await m.save(u);
      if (suspend) await this.tokens.revokeAllForUser(u.id, m);
      await this.emitUser(m, u);
      await this.log(m, admin, {
        action: suspend
          ? AdminAction.UserSuspended
          : AdminAction.UserReactivated,
        targetType: 'user',
        targetId: u.id,
        summary: suspend
          ? `Khóa tài khoản ${u.email}: ${dto.reason}`
          : `Mở khóa tài khoản ${u.email}${dto.reason ? `: ${dto.reason}` : ''}`,
        meta: { reason: dto.reason ?? null },
      });
    });
    return this.userDetail(id);
  }

  async setRole(
    admin: AuthUser,
    id: string,
    dto: SetUserRoleDto,
  ): Promise<AdminUserDetail> {
    if (id === admin.id) {
      throw new BadRequestException('Không thể tự đổi vai trò của mình');
    }
    await this.ds.transaction(async (m) => {
      const u = await this.lockUser(m, id);
      if (u.role === dto.role) return;
      if (u.status !== UserStatus.Active) {
        throw new BadRequestException(
          'Mở khóa tài khoản trước khi đổi vai trò',
        );
      }
      if (dto.role === UserRole.Seller) {
        const has = await m
          .getRepository(SellerProfile)
          .exists({ where: { userId: u.id } });
        if (!has) {
          throw new BadRequestException(
            'Người dùng chưa có hồ sơ nghệ sĩ — họ cần tự tạo hồ sơ trước',
          );
        }
      }
      const from = u.role;
      u.role = dto.role;
      await m.save(u);
      // Token cũ mang vai trò cũ => buộc đăng nhập lại để nhận vai trò mới.
      await this.tokens.revokeAllForUser(u.id, m);
      await this.outbox.enqueue(m, identityEvents.userUpdated(u));
      await this.log(m, admin, {
        action: AdminAction.UserRoleChanged,
        targetType: 'user',
        targetId: u.id,
        summary: `Đổi vai trò ${u.email}: ${from} → ${dto.role}`,
        meta: { from, to: dto.role },
      });
    });
    return this.userDetail(id);
  }

  async stats(days = 30): Promise<UserStats> {
    const [row] = await this.ds.query<
      {
        total: number;
        collector: number;
        seller: number;
        admin: number;
        suspended: number;
        new_in_period: number;
        active7: number;
        pending: number;
      }[]
    >(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE role = 'collector')::int AS collector,
              count(*) FILTER (WHERE role = 'seller')::int AS seller,
              count(*) FILTER (WHERE role = 'admin')::int AS admin,
              count(*) FILTER (WHERE status = 'suspended')::int AS suspended,
              count(*) FILTER (WHERE created_at >= now() - make_interval(days => $1))::int AS new_in_period,
              count(*) FILTER (WHERE last_login_at >= now() - interval '7 days')::int AS active7,
              (SELECT count(*)::int FROM seller_profiles WHERE verification_status = 'pending') AS pending
         FROM users WHERE deleted_at IS NULL`,
      [days],
    );
    const daily = await this.ds.query<{ date: string; signups: number }[]>(
      `SELECT to_char(d, 'YYYY-MM-DD') AS date,
              (SELECT count(*)::int FROM users u
                WHERE u.deleted_at IS NULL
                  AND (u.created_at AT TIME ZONE $2)::date = d) AS signups
         FROM generate_series(
                (now() AT TIME ZONE $2)::date - ($1::int - 1),
                (now() AT TIME ZONE $2)::date,
                interval '1 day') AS g(d)
        ORDER BY d`,
      [days, TZ],
    );
    return {
      total: row.total,
      byRole: {
        collector: row.collector,
        seller: row.seller,
        admin: row.admin,
      },
      suspended: row.suspended,
      newInPeriod: row.new_in_period,
      activeLast7Days: row.active7,
      pendingVerification: row.pending,
      daily,
    };
  }

  /* ------------------------------------------------------------ xác minh nghệ sĩ */

  async verificationQueue(
    q: VerificationQueueQueryDto,
  ): Promise<Page<VerificationItem>> {
    const status = q.status ?? SellerVerificationStatus.Pending;
    const qb = this.ds
      .getRepository(SellerProfile)
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.websites', 'w')
      .innerJoinAndMapOne('p.owner', User, 'u', 'u.id = p.user_id')
      .where('p.verification_status = :status', { status })
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize);
    if (q.q) {
      qb.andWhere(
        `(p.display_name ILIKE :q OR p.slug ILIKE :q OR u.email ILIKE :q)`,
        { q: `%${escapeLike(q.q)}%` },
      );
    }
    if (status === SellerVerificationStatus.Pending) {
      qb.orderBy('p.verificationRequestedAt', 'ASC', 'NULLS FIRST');
    } else {
      qb.orderBy('p.updatedAt', 'DESC');
    }
    qb.addOrderBy('p.id', 'ASC');
    const [rows, total] = await qb.getManyAndCount();
    return toPage(
      rows.map((p) =>
        this.toVerification(p, (p as SellerProfile & { owner: User }).owner),
      ),
      total,
      q,
    );
  }

  async reviewVerification(
    admin: AuthUser,
    profileId: string,
    dto: ReviewVerificationDto,
  ): Promise<VerificationItem> {
    if (dto.status === SellerVerificationStatus.Rejected && !dto.note) {
      throw new BadRequestException(
        'Nhập lý do từ chối để nghệ sĩ biết cần bổ sung gì',
      );
    }
    const profile = await this.sellers.setVerification(
      profileId,
      dto.status,
      dto.note,
      (m, p) =>
        this.log(m, admin, {
          action:
            dto.status === SellerVerificationStatus.Verified
              ? AdminAction.SellerVerified
              : AdminAction.SellerRejected,
          targetType: 'seller_profile',
          targetId: p.id,
          summary:
            dto.status === SellerVerificationStatus.Verified
              ? `Duyệt xác minh ${p.displayName} (@${p.slug})`
              : `Từ chối xác minh ${p.displayName} (@${p.slug}): ${dto.note}`,
          meta: { userId: p.userId, note: dto.note ?? null },
        }),
    );
    const owner = await this.ds
      .getRepository(User)
      .findOneByOrFail({ id: profile.userId });
    return this.toVerification(profile, owner);
  }

  /* ------------------------------------------------------------ nhật ký */

  async audit(
    q: Pick<AuditQueryDto, 'page' | 'pageSize' | 'targetId'>,
    targetIds?: string[],
  ): Promise<Page<AuditLogView>> {
    const qb = this.ds
      .getRepository(AdminAuditLog)
      .createQueryBuilder('l')
      .orderBy('l.createdAt', 'DESC')
      .addOrderBy('l.id', 'ASC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize);
    const ids = targetIds ?? (q.targetId ? [q.targetId] : null);
    if (ids) qb.where('l.target_id IN (:...ids)', { ids });
    const [rows, total] = await qb.getManyAndCount();
    const admins = rows.length
      ? await this.ds.getRepository(User).find({
          where: rows.map((r) => ({ id: r.adminId })),
          withDeleted: true,
        })
      : [];
    const byId = new Map(admins.map((a) => [a.id, a]));
    return toPage(
      rows.map((r) => {
        const a = byId.get(r.adminId);
        return {
          id: r.id,
          action: r.action,
          targetType: r.targetType,
          targetId: r.targetId,
          summary: r.summary,
          meta: r.meta,
          createdAt: r.createdAt.toISOString(),
          admin: a ? { id: a.id, fullName: a.fullName, email: a.email } : null,
        };
      }),
      total,
      { page: q.page, pageSize: q.pageSize },
    );
  }

  /* ------------------------------------------------------------ nội bộ */

  private async lockUser(m: EntityManager, id: string): Promise<User> {
    const u = await m.getRepository(User).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!u) throw new NotFoundException('Không tìm thấy người dùng');
    return u;
  }

  /** identity.user.updated + (nếu là nghệ sĩ) identity.seller_profile.upserted với ownerActive. */
  private async emitUser(m: EntityManager, u: User): Promise<void> {
    await this.outbox.enqueue(m, identityEvents.userUpdated(u));
    const profile = await m
      .getRepository(SellerProfile)
      .findOne({ where: { userId: u.id } });
    if (profile) {
      await this.outbox.enqueue(
        m,
        identityEvents.sellerProfileUpserted(
          profile,
          u.status === UserStatus.Active,
        ),
      );
    }
  }

  private async log(
    m: EntityManager,
    admin: AuthUser,
    entry: Pick<
      AdminAuditLog,
      'action' | 'targetType' | 'targetId' | 'summary' | 'meta'
    >,
  ): Promise<void> {
    await m.getRepository(AdminAuditLog).save(
      m.getRepository(AdminAuditLog).create({
        ...entry,
        summary: entry.summary.slice(0, 500),
        adminId: admin.id,
      }),
    );
  }

  private toItem(u: User): AdminUserItem {
    const p = u.sellerProfile;
    return {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      avatarUrl: u.avatarUrl,
      role: u.role,
      status: u.status,
      emailVerified: u.emailVerifiedAt !== null,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: iso(u.lastLoginAt),
      suspendedAt: iso(u.suspendedAt),
      seller: p
        ? {
            id: p.id,
            slug: p.slug,
            displayName: p.displayName,
            profileType: p.profileType,
            verificationStatus: p.verificationStatus,
          }
        : null,
    };
  }

  private toVerification(p: SellerProfile, owner: User): VerificationItem {
    return {
      profileId: p.id,
      userId: p.userId,
      slug: p.slug,
      displayName: p.displayName,
      profileType: p.profileType,
      avatarUrl: p.avatarUrl,
      bio: p.bio,
      location: p.location,
      socialLinks: (p.socialLinks ?? {}) as Record<string, string>,
      websites: (p.websites ?? [])
        .slice()
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((w) => ({ title: w.title, url: w.url, type: w.type })),
      taxCode: p.taxCode,
      verificationStatus: p.verificationStatus,
      verificationNote: p.verificationNote,
      verificationRequestedAt: iso(p.verificationRequestedAt),
      verifiedAt: iso(p.verifiedAt),
      createdAt: p.createdAt.toISOString(),
      owner: {
        email: owner.email,
        fullName: owner.fullName,
        status: owner.status,
      },
    };
  }
}
