import type { AuthUser, Page } from '@app/common';
import { toPage, UserRole } from '@app/common';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { CartService } from '../cart/cart.service';
import { ArtworkSummary } from '../catalog/catalog-projection.entities';
import { MIN_PAYABLE_AMOUNT } from '../common/limits';
import { formatVnd } from '../common/money';
import {
  CreatePromotionDto,
  PreviewPromotionDto,
  PromotionListQueryDto,
  UpdatePromotionDto,
} from './dto/promotion.dto';
import {
  DiscountType,
  Promotion,
  PromotionRedemption,
} from './promotion.entities';

export interface PromotionResponse {
  id: string;
  code: string;
  description: string | null;
  /** null = mã của sàn. */
  sellerId: string | null;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  startsAt: string;
  endsAt: string | null;
  maxUses: number | null;
  maxUsesPerUser: number;
  usedCount: number;
  isActive: boolean;
  createdAt: string;
}

/** Một dòng hàng để tính giảm giá. */
export interface PricedLine {
  sellerId: string;
  lineTotal: number;
}

/** Kết quả áp mã cho một tập dòng hàng. */
export interface PromotionQuote {
  promotion: Promotion;
  /** Tổng tiền hàng được áp mã (cả đơn nếu là mã sàn, phần của nghệ sĩ nếu là mã nghệ sĩ). */
  eligibleSubtotal: number;
  discount: number;
  /** Số tiền giảm chia theo nghệ sĩ (mã nghệ sĩ: chỉ 1 người; mã sàn: chia theo tỷ lệ). */
  bySeller: Map<string, number>;
}

export interface PromotionPreview {
  code: string;
  description: string | null;
  sellerId: string | null;
  subtotal: number;
  eligibleSubtotal: number;
  discountAmount: number;
  totalAmount: number;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Mã giảm giá. Nghệ sĩ tạo mã cho tác phẩm của mình (nghệ sĩ chịu phần giảm); admin tạo mã sàn
 * (áp cho cả đơn, sàn chịu). Một đơn dùng tối đa 1 mã; hủy đơn thì trả lại lượt dùng.
 */
@Injectable()
export class PromotionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cart: CartService,
  ) {}

  /** Nghệ sĩ: mã của mình. Admin: mã của sàn. */
  async list(
    user: AuthUser,
    q: PromotionListQueryDto,
  ): Promise<Page<PromotionResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(Promotion)
      .findAndCount({
        where: {
          sellerId: this.ownerOf(user) ?? IsNull(),
          ...(q.state ? { isActive: q.state === 'active' } : {}),
        },
        order: { createdAt: 'DESC' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      });
    return toPage(rows.map(toResponse), total, q);
  }

  async create(
    user: AuthUser,
    dto: CreatePromotionDto,
  ): Promise<PromotionResponse> {
    validateRules(dto);
    const repo = this.dataSource.getRepository(Promotion);
    if (await repo.exists({ where: { code: dto.code } })) {
      throw new ConflictException(`Mã ${dto.code} đã tồn tại`);
    }
    const p = await repo.save(
      repo.create({
        sellerId: this.ownerOf(user),
        code: dto.code,
        description: dto.description ?? null,
        discountType: dto.discountType,
        discountValue: dto.discountValue,
        minOrderAmount: dto.minOrderAmount ?? 0,
        maxDiscountAmount: dto.maxDiscountAmount ?? null,
        startsAt: dto.startsAt ?? new Date(),
        endsAt: dto.endsAt ?? null,
        maxUses: dto.maxUses ?? null,
        maxUsesPerUser: dto.maxUsesPerUser ?? 1,
        isActive: true,
      }),
    );
    return toResponse(p);
  }

  async update(
    user: AuthUser,
    id: string,
    dto: UpdatePromotionDto,
  ): Promise<PromotionResponse> {
    return this.dataSource.transaction(async (m) => {
      const p = await m.findOne(Promotion, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!p || p.sellerId !== this.ownerOf(user)) {
        throw new NotFoundException('Không tìm thấy mã giảm giá');
      }
      const changesValue =
        (dto.discountType !== undefined &&
          dto.discountType !== p.discountType) ||
        (dto.discountValue !== undefined &&
          dto.discountValue !== p.discountValue);
      if (changesValue && p.usedCount > 0) {
        throw new BadRequestException(
          'Mã đã có người dùng: không đổi được mức giảm, hãy tạo mã mới',
        );
      }
      if (dto.isActive !== undefined) p.isActive = dto.isActive;
      if (dto.description !== undefined) p.description = dto.description;
      if (dto.discountType !== undefined) p.discountType = dto.discountType;
      if (dto.discountValue !== undefined) p.discountValue = dto.discountValue;
      if (dto.minOrderAmount !== undefined)
        p.minOrderAmount = dto.minOrderAmount;
      if (dto.maxDiscountAmount !== undefined)
        p.maxDiscountAmount = dto.maxDiscountAmount;
      if (dto.endsAt !== undefined) p.endsAt = dto.endsAt;
      if (dto.maxUses !== undefined) p.maxUses = dto.maxUses;
      if (dto.maxUsesPerUser !== undefined)
        p.maxUsesPerUser = dto.maxUsesPerUser;
      validateRules(p);
      if (p.maxUses !== null && p.maxUses < p.usedCount) {
        throw new BadRequestException(
          `Mã đã được dùng ${p.usedCount} lần, giới hạn không được nhỏ hơn`,
        );
      }
      return toResponse(await m.save(p));
    });
  }

  /** Người mua xem trước số tiền giảm cho giỏ hàng (hoặc "Mua ngay"). */
  async preview(
    user: AuthUser,
    dto: PreviewPromotionDto,
  ): Promise<PromotionPreview> {
    const m = this.dataSource.manager;
    const lines = dto.items
      ? dto.items
      : (await this.cart.lines(m, user.id)).map((l) => ({
          artworkId: l.artworkId,
          quantity: l.quantity,
        }));
    if (!lines.length) throw new BadRequestException('Giỏ hàng đang trống');
    const artworks = await m.find(ArtworkSummary, {
      where: { artworkId: In(lines.map((l) => l.artworkId)) },
    });
    const priced: PricedLine[] = lines.flatMap((l) => {
      const a = artworks.find((x) => x.artworkId === l.artworkId);
      return a?.price
        ? [{ sellerId: a.sellerId, lineTotal: a.price * l.quantity }]
        : [];
    });
    const q = await this.quote(m, dto.code, user.id, priced, false);
    const subtotal = priced.reduce((s, l) => s + l.lineTotal, 0);
    return {
      code: q.promotion.code,
      description: q.promotion.description,
      sellerId: q.promotion.sellerId,
      subtotal,
      eligibleSubtotal: q.eligibleSubtotal,
      discountAmount: q.discount,
      totalAmount: subtotal - q.discount,
    };
  }

  /**
   * Kiểm tra mã và tính số tiền giảm. lock = true (lúc đặt hàng): khóa dòng mã để đếm lượt
   * chính xác khi nhiều người dùng cùng lúc.
   */
  async quote(
    m: EntityManager,
    rawCode: string,
    userId: string,
    lines: PricedLine[],
    lock: boolean,
  ): Promise<PromotionQuote> {
    const code = rawCode.trim().toUpperCase();
    const p = await m.findOne(Promotion, {
      where: { code },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    const now = Date.now();
    if (!p || !p.isActive)
      throw new BadRequestException(`Mã ${code} không tồn tại hoặc đã tắt`);
    if (p.startsAt.getTime() > now)
      throw new BadRequestException(`Mã ${code} chưa đến thời gian áp dụng`);
    if (p.endsAt && p.endsAt.getTime() <= now)
      throw new BadRequestException(`Mã ${code} đã hết hạn`);
    if (p.maxUses !== null && p.usedCount >= p.maxUses)
      throw new BadRequestException(`Mã ${code} đã hết lượt sử dụng`);
    const used = await m.count(PromotionRedemption, {
      where: { promotionId: p.id, userId },
    });
    if (used >= p.maxUsesPerUser)
      throw new BadRequestException(`Bạn đã dùng hết lượt của mã ${code}`);

    const eligible = p.sellerId
      ? lines.filter((l) => l.sellerId === p.sellerId)
      : lines;
    const eligibleSubtotal = eligible.reduce((s, l) => s + l.lineTotal, 0);
    if (!eligibleSubtotal) {
      throw new BadRequestException(
        `Mã ${code} chỉ áp dụng cho tác phẩm của nghệ sĩ phát hành mã`,
      );
    }
    if (eligibleSubtotal < p.minOrderAmount) {
      throw new BadRequestException(
        `Mã ${code} áp dụng cho đơn từ ${formatVnd(p.minOrderAmount)}`,
      );
    }
    const total = lines.reduce((s, l) => s + l.lineTotal, 0);
    let discount =
      p.discountType === DiscountType.Percent
        ? Math.floor((eligibleSubtotal * p.discountValue) / 100)
        : p.discountValue;
    if (p.maxDiscountAmount !== null)
      discount = Math.min(discount, p.maxDiscountAmount);
    discount = Math.min(discount, eligibleSubtotal, total - MIN_PAYABLE_AMOUNT);
    if (discount <= 0) {
      throw new BadRequestException(
        `Đơn sau giảm giá phải từ ${formatVnd(MIN_PAYABLE_AMOUNT)}`,
      );
    }
    return {
      promotion: p,
      eligibleSubtotal,
      discount,
      bySeller: splitBySeller(eligible, discount),
    };
  }

  /** Ghi nhận đã dùng mã cho đơn (trong transaction tạo đơn, mã đã được khóa bởi quote). */
  async redeem(
    m: EntityManager,
    q: PromotionQuote,
    orderId: string,
    userId: string,
  ): Promise<void> {
    await m.insert(PromotionRedemption, {
      promotionId: q.promotion.id,
      orderId,
      userId,
      discountAmount: q.discount,
    });
    await m.increment(Promotion, { id: q.promotion.id }, 'usedCount', 1);
  }

  /** Đơn bị hủy: trả lại lượt dùng mã. */
  async release(m: EntityManager, orderId: string): Promise<void> {
    const rows = await m.find(PromotionRedemption, { where: { orderId } });
    for (const r of rows) {
      await m.delete(PromotionRedemption, { id: r.id });
      await m.query(
        `UPDATE promotions SET used_count = GREATEST(used_count - 1, 0), updated_at = now() WHERE id = $1`,
        [r.promotionId],
      );
    }
  }

  /** Admin quản lý mã sàn (seller_id NULL); nghệ sĩ quản lý mã của mình. */
  private ownerOf(user: AuthUser): string | null {
    if (user.role === UserRole.Admin) return null;
    if (user.role === UserRole.Seller) return user.id;
    throw new ForbiddenException('Chỉ nghệ sĩ hoặc admin tạo được mã giảm giá');
  }
}

function validateRules(p: {
  discountType?: DiscountType;
  discountValue?: number;
  startsAt?: Date | null;
  endsAt?: Date | null;
}): void {
  if (p.discountType === DiscountType.Percent && (p.discountValue ?? 0) > 100) {
    throw new BadRequestException('Giảm theo % tối đa 100');
  }
  if (p.endsAt && p.startsAt && p.endsAt.getTime() <= p.startsAt.getTime()) {
    throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu');
  }
}

/** Chia số tiền giảm theo tỷ lệ tiền hàng của từng nghệ sĩ (phần dư dồn cho người cuối). */
function splitBySeller(
  lines: PricedLine[],
  discount: number,
): Map<string, number> {
  const bySeller = new Map<string, number>();
  for (const l of lines)
    bySeller.set(l.sellerId, (bySeller.get(l.sellerId) ?? 0) + l.lineTotal);
  const total = [...bySeller.values()].reduce((s, v) => s + v, 0);
  const out = new Map<string, number>();
  let left = discount;
  const entries = [...bySeller.entries()];
  entries.forEach(([sellerId, sub], i) => {
    const share =
      i === entries.length - 1 ? left : Math.floor((discount * sub) / total);
    out.set(sellerId, share);
    left -= share;
  });
  return out;
}

function toResponse(p: Promotion): PromotionResponse {
  return {
    id: p.id,
    code: p.code,
    description: p.description,
    sellerId: p.sellerId,
    discountType: p.discountType,
    discountValue: p.discountValue,
    minOrderAmount: p.minOrderAmount,
    maxDiscountAmount: p.maxDiscountAmount,
    startsAt: p.startsAt.toISOString(),
    endsAt: iso(p.endsAt),
    maxUses: p.maxUses,
    maxUsesPerUser: p.maxUsesPerUser,
    usedCount: p.usedCount,
    isActive: p.isActive,
    createdAt: p.createdAt.toISOString(),
  };
}
