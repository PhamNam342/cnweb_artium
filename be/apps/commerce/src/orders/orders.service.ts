import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import { CommerceEvents, OrderCreatedPayload } from '@app/contracts';
import { OutboxService } from '@app/database';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In } from 'typeorm';
import { CartService } from '../cart/cart.service';
import { ArtworkSummary } from '../catalog/catalog-projection.entities';
import { purchaseProblem } from '../catalog/purchasable';
import { PaymentStatus } from '../payments/payment.entities';
import { PaymentsService } from '../payments/payments.service';
import {
  PromotionQuote,
  PromotionsService,
} from '../promotions/promotions.service';
import { CreateOrderDto, OrderListQueryDto } from './dto/order.dto';
import { OrderLifecycleService } from './order-lifecycle.service';
import {
  Order,
  OrderItem,
  OrderStatus,
  SellerOrder,
  SellerOrderStatus,
} from './order.entities';
import { OrderMapper, OrderResponse } from './order.mapper';

export interface OrderProblem {
  artworkId: string;
  title: string;
  reason: string;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);
  private readonly ttlMinutes: number;
  private readonly feePercent: number;

  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly cart: CartService,
    private readonly lifecycle: OrderLifecycleService,
    private readonly payments: PaymentsService,
    private readonly mapper: OrderMapper,
    private readonly promotions: PromotionsService,
    config: ConfigService,
  ) {
    this.ttlMinutes = Number(config.get('ORDER_PAYMENT_TTL_MINUTES', 15));
    this.feePercent = Number(config.get('PLATFORM_FEE_PERCENT', 10));
  }

  /**
   * Đặt hàng từ giỏ (hoặc "Mua ngay" với `items`). Kiểm tra trên projection, tạo đơn chờ thanh toán
   * tách theo nghệ sĩ, rồi phát commerce.order.created để catalog giữ hàng. Link thanh toán có sau
   * khi giữ hàng xong (stage: reserving → awaiting_payment).
   */
  async create(user: AuthUser, dto: CreateOrderDto): Promise<OrderResponse> {
    this.payments.assertAvailable();
    const orderId = await this.dataSource.transaction(async (m) => {
      const fromCart = !dto.items;
      const lines = fromCart
        ? await this.cart.lines(m, user.id)
        : (dto.items ?? []).map((i) => ({
            artworkId: i.artworkId,
            quantity: i.quantity,
            sellerId: '',
          }));
      if (!lines.length) throw new BadRequestException('Giỏ hàng đang trống');

      const artworks = await m.find(ArtworkSummary, {
        where: { artworkId: In(lines.map((l) => l.artworkId)) },
      });
      const byId = new Map(artworks.map((a) => [a.artworkId, a]));
      const problems: OrderProblem[] = [];
      for (const l of lines) {
        const a = byId.get(l.artworkId);
        const reason = purchaseProblem(a, l.quantity, user.id);
        if (reason)
          problems.push({
            artworkId: l.artworkId,
            title: a?.title ?? 'Tác phẩm',
            reason,
          });
      }
      if (problems.length) {
        throw new ConflictException({
          message:
            problems.length === 1
              ? `${problems[0].title}: ${problems[0].reason}`
              : 'Một số tác phẩm không còn mua được',
          problems,
          errors: problems.map((p) => `${p.title}: ${p.reason}`),
        });
      }

      const [{ n }] = await m.query<{ n: string }[]>(
        `SELECT nextval('order_number_seq') AS n`,
      );
      const now = new Date();
      const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
      const bySeller = new Map<
        string,
        { artwork: ArtworkSummary; quantity: number }[]
      >();
      for (const l of lines) {
        const a = byId.get(l.artworkId)!;
        bySeller.set(a.sellerId, [
          ...(bySeller.get(a.sellerId) ?? []),
          { artwork: a, quantity: l.quantity },
        ]);
      }
      const subtotal = lines.reduce(
        (s, l) => s + byId.get(l.artworkId)!.price! * l.quantity,
        0,
      );
      const promo: PromotionQuote | null = dto.promotionCode
        ? await this.promotions.quote(
            m,
            dto.promotionCode,
            user.id,
            lines.map((l) => {
              const a = byId.get(l.artworkId)!;
              return { sellerId: a.sellerId, lineTotal: a.price! * l.quantity };
            }),
            true,
          )
        : null;
      const discount = promo?.discount ?? 0;

      const order = await m.save(
        m.create(Order, {
          orderNumber: `ART-${ymd}-${String(n).padStart(6, '0')}`,
          buyerId: user.id,
          status: OrderStatus.PendingPayment,
          subtotalAmount: subtotal,
          discountAmount: discount,
          shippingAmount: 0,
          totalAmount: subtotal - discount,
          promotionCode: promo?.promotion.code ?? null,
          shippingAddress: {
            fullName: dto.shippingAddress.fullName,
            phone: dto.shippingAddress.phone,
            line1: dto.shippingAddress.line1,
            ward: dto.shippingAddress.ward ?? null,
            district: dto.shippingAddress.district ?? null,
            province: dto.shippingAddress.province,
          },
          buyerNote: dto.buyerNote ?? null,
          paymentExpiresAt: new Date(now.getTime() + this.ttlMinutes * 60_000),
        }),
      );

      const eventItems: OrderCreatedPayload['items'] = [];
      for (const [sellerId, group] of bySeller) {
        const sub = group.reduce(
          (s, g) => s + g.artwork.price! * g.quantity,
          0,
        );
        const { fee, net } = this.split(sub, sellerId, promo);
        const so = await m.save(
          m.create(SellerOrder, {
            orderId: order.id,
            sellerId,
            status: SellerOrderStatus.Pending,
            subtotalAmount: sub,
            shippingAmount: 0,
            platformFeeAmount: fee,
            sellerNetAmount: net,
          }),
        );
        await m.insert(
          OrderItem,
          group.map((g) => ({
            orderId: order.id,
            sellerOrderId: so.id,
            artworkId: g.artwork.artworkId,
            artworkTitle: g.artwork.title,
            artworkImageUrl: g.artwork.coverImageUrl,
            unitPrice: g.artwork.price!,
            quantity: g.quantity,
            lineTotal: g.artwork.price! * g.quantity,
          })),
        );
        eventItems.push(
          ...group.map((g) => ({
            artworkId: g.artwork.artworkId,
            sellerId,
            quantity: g.quantity,
            unitPrice: g.artwork.price!,
          })),
        );
      }
      if (promo) await this.promotions.redeem(m, promo, order.id, user.id);
      if (fromCart)
        await this.cart.removeArtworks(
          m,
          user.id,
          lines.map((l) => l.artworkId),
        );

      const payload: OrderCreatedPayload = {
        orderId: order.id,
        orderNumber: order.orderNumber,
        buyerId: user.id,
        items: eventItems,
        expiresAt: order.paymentExpiresAt.toISOString(),
      };
      await this.outbox.enqueue(m, {
        aggregateType: 'Order',
        aggregateId: order.id,
        type: CommerceEvents.OrderCreated,
        payload,
      });
      this.logger.log(
        `Tạo đơn ${order.orderNumber} (${order.totalAmount} đ${promo ? `, mã ${promo.promotion.code}` : ''})`,
      );
      return order.id;
    });
    return this.get(user, orderId);
  }

  /**
   * Phí sàn và tiền nghệ sĩ nhận của một phần đơn.
   * Mã của nghệ sĩ: nghệ sĩ chịu phần giảm (phí tính trên tiền sau giảm).
   * Mã của sàn: sàn chịu (trừ vào phí sàn, có thể âm = sàn bù thêm), nghệ sĩ nhận đủ.
   */
  private split(
    sub: number,
    sellerId: string,
    promo: PromotionQuote | null,
  ): { fee: number; net: number } {
    const share = promo?.bySeller.get(sellerId) ?? 0;
    if (promo?.promotion.sellerId) {
      const base = sub - share;
      const fee = Math.round((base * this.feePercent) / 100);
      return { fee, net: base - fee };
    }
    const fee = Math.round((sub * this.feePercent) / 100);
    return { fee: fee - share, net: sub - fee };
  }

  async list(
    user: AuthUser,
    q: OrderListQueryDto,
  ): Promise<Page<OrderResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(Order)
      .findAndCount({
        where: {
          buyerId: user.id,
          ...(q.status ? { status: q.status as OrderStatus } : {}),
        },
        order: { createdAt: 'DESC' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      });
    const items = await this.mapper.orders(this.dataSource.manager, rows);
    return toPage(items, total, q);
  }

  async get(user: AuthUser, id: string): Promise<OrderResponse> {
    const order = await this.dataSource
      .getRepository(Order)
      .findOne({ where: { id } });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    if (order.buyerId !== user.id)
      throw new ForbiddenException('Không phải đơn của bạn');
    const [res] = await this.mapper.orders(this.dataSource.manager, [order]);
    return res;
  }

  async cancel(user: AuthUser, id: string): Promise<OrderResponse> {
    const payment = await this.dataSource.transaction(async (m) => {
      const order = await this.lifecycle.lock(m, id);
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.buyerId !== user.id)
        throw new ForbiddenException('Không phải đơn của bạn');
      if (order.status !== OrderStatus.PendingPayment) {
        throw new BadRequestException('Chỉ hủy được đơn đang chờ thanh toán');
      }
      return this.lifecycle.cancel(
        m,
        order,
        'Người mua hủy đơn',
        PaymentStatus.Cancelled,
      );
    });
    await this.payments.cancelLink(payment, 'Người mua hủy đơn');
    return this.get(user, id);
  }

  /** Hủy các đơn quá hạn thanh toán (job định kỳ). Trả về số đơn đã hủy. */
  async expireDue(limit = 50): Promise<number> {
    const due = await this.dataSource
      .getRepository(Order)
      .createQueryBuilder('o')
      .select('o.id', 'id')
      .where('o.status = :s', { s: OrderStatus.PendingPayment })
      .andWhere('o.payment_expires_at < now()')
      .orderBy('o.payment_expires_at')
      .limit(limit)
      .getRawMany<{ id: string }>();
    let n = 0;
    for (const { id } of due) {
      const payment = await this.dataSource.transaction(async (m) => {
        const order = await m
          .getRepository(Order)
          .createQueryBuilder('o')
          .where('o.id = :id', { id })
          .setLock('pessimistic_write')
          .setOnLocked('skip_locked')
          .getOne();
        if (!order || order.status !== OrderStatus.PendingPayment)
          return undefined;
        n++;
        return this.lifecycle.cancel(
          m,
          order,
          'Hết hạn thanh toán',
          PaymentStatus.Expired,
        );
      });
      if (payment !== undefined)
        await this.payments.cancelLink(payment, 'Hết hạn thanh toán');
    }
    return n;
  }

  /** catalog.reservation.failed: hủy đơn kèm lý do cụ thể từng tác phẩm. */
  async reservationFailed(
    orderId: string,
    problems: { artworkId: string; reason: string }[],
  ): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const order = await this.lifecycle.lock(m, orderId);
      if (!order) return;
      const items = await m.find(OrderItem, { where: { orderId } });
      const title = (id: string) =>
        items.find((i) => i.artworkId === id)?.artworkTitle ?? 'Tác phẩm';
      const reason = problems.length
        ? problems.map((p) => `${title(p.artworkId)}: ${p.reason}`).join('; ')
        : 'Không giữ được hàng';
      await this.lifecycle.cancel(m, order, reason, PaymentStatus.Failed);
    });
  }
}
