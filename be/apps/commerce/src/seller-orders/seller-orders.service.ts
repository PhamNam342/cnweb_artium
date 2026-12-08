import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import {
  CommerceEvents,
  SellerOrderDeliveredPayload,
  SellerOrderShipmentPayload,
} from '@app/contracts';
import { OutboxService } from '@app/database';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In, Not } from 'typeorm';
import {
  Order,
  OrderStatus,
  SellerOrder,
  SellerOrderStatus,
} from '../orders/order.entities';
import { OrderMapper, SellerOrderResponse } from '../orders/order.mapper';
import {
  SellerOrderListQueryDto,
  ShipSellerOrderDto,
} from './dto/seller-order.dto';

/** Đơn bán của nghệ sĩ: chỉ đơn ĐÃ THANH TOÁN (đơn chờ thanh toán / bị hủy trước khi trả không hiện). */
const VISIBLE = [
  SellerOrderStatus.Confirmed,
  SellerOrderStatus.Shipped,
  SellerOrderStatus.Delivered,
];

@Injectable()
export class SellerOrdersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly mapper: OrderMapper,
  ) {}

  async list(
    user: AuthUser,
    q: SellerOrderListQueryDto,
  ): Promise<Page<SellerOrderResponse> & { counts: Record<string, number> }> {
    const repo = this.dataSource.getRepository(SellerOrder);
    const [rows, total] = await repo.findAndCount({
      where: {
        sellerId: user.id,
        status: q.status ? (q.status as SellerOrderStatus) : In(VISIBLE),
      },
      order: { createdAt: 'DESC' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    });
    const countRows = await repo
      .createQueryBuilder('s')
      .select('s.status', 'status')
      .addSelect('COUNT(*)::int', 'n')
      .where('s.seller_id = :id', { id: user.id })
      .andWhere('s.status IN (:...v)', { v: VISIBLE })
      .groupBy('s.status')
      .getRawMany<{ status: SellerOrderStatus; n: number }>();
    const items = await this.toResponses(this.dataSource.manager, rows, true);
    return {
      ...toPage(items, total, q),
      counts: Object.fromEntries(
        VISIBLE.map((s) => [s, countRows.find((r) => r.status === s)?.n ?? 0]),
      ),
    };
  }

  async get(user: AuthUser, id: string): Promise<SellerOrderResponse> {
    const s = await this.dataSource
      .getRepository(SellerOrder)
      .findOne({ where: { id } });
    if (!s || s.sellerId !== user.id || !VISIBLE.includes(s.status)) {
      throw new NotFoundException('Không tìm thấy đơn bán');
    }
    const [res] = await this.toResponses(this.dataSource.manager, [s], true);
    return res;
  }

  /** Nghệ sĩ báo đã gửi hàng (kèm đơn vị vận chuyển, mã vận đơn). */
  async ship(
    user: AuthUser,
    id: string,
    dto: ShipSellerOrderDto,
  ): Promise<SellerOrderResponse> {
    await this.dataSource.transaction(async (m) => {
      const { s, order } = await this.lockForUpdate(m, id);
      if (s.sellerId !== user.id)
        throw new NotFoundException('Không tìm thấy đơn bán');
      if (s.status !== SellerOrderStatus.Confirmed) {
        throw new BadRequestException(
          'Chỉ gửi hàng được đơn đã thanh toán, chưa gửi',
        );
      }
      const refundPending = await m.query<unknown[]>(
        `SELECT 1 FROM refunds r JOIN payments p ON p.id = r.payment_id
          WHERE p.order_id = $1 AND r.status = 'pending' LIMIT 1`,
        [order.id],
      );
      if (refundPending.length) {
        throw new BadRequestException(
          'Người mua đang yêu cầu hủy đơn và hoàn tiền — chưa gửi hàng, chờ Artium xử lý',
        );
      }
      s.status = SellerOrderStatus.Shipped;
      s.carrier = dto.carrier;
      s.trackingNumber = dto.trackingNumber;
      s.shippedAt = new Date();
      await m.save(s);
      await this.emit(m, CommerceEvents.SellerOrderShipped, s, order);
    });
    return this.get(user, id);
  }

  /**
   * Xác nhận đã giao: nghệ sĩ hoặc người mua ("Đã nhận hàng").
   * Mọi phần đơn đã giao => đơn của người mua chuyển "Hoàn tất".
   */
  async deliver(
    user: AuthUser,
    id: string,
  ): Promise<{ status: SellerOrderStatus; orderStatus: OrderStatus }> {
    return this.dataSource.transaction(async (m) => {
      const { s, order } = await this.lockForUpdate(m, id);
      if (s.sellerId !== user.id && order.buyerId !== user.id) {
        throw new ForbiddenException('Bạn không có quyền với đơn này');
      }
      if (s.status === SellerOrderStatus.Delivered) {
        return { status: s.status, orderStatus: order.status };
      }
      if (s.status !== SellerOrderStatus.Shipped) {
        throw new BadRequestException('Đơn chưa được gửi đi');
      }
      s.status = SellerOrderStatus.Delivered;
      s.deliveredAt = new Date();
      await m.save(s);
      const remaining = await m.count(SellerOrder, {
        where: {
          orderId: order.id,
          status: Not(
            In([SellerOrderStatus.Delivered, SellerOrderStatus.Cancelled]),
          ),
        },
      });
      if (remaining === 0 && order.status === OrderStatus.Paid) {
        order.status = OrderStatus.Completed;
        await m.save(order);
      }
      await this.emit(m, CommerceEvents.SellerOrderDelivered, s, order, {
        confirmedById: user.id,
        orderCompleted: order.status === OrderStatus.Completed,
      });
      return { status: s.status, orderStatus: order.status };
    });
  }

  private async lockForUpdate(
    m: EntityManager,
    id: string,
  ): Promise<{ s: SellerOrder; order: Order }> {
    const s = await m.findOne(SellerOrder, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!s) throw new NotFoundException('Không tìm thấy đơn bán');
    const order = await m.findOne(Order, {
      where: { id: s.orderId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    return { s, order };
  }

  private async emit(
    m: EntityManager,
    type: string,
    s: SellerOrder,
    order: Order,
    delivery?: Pick<
      SellerOrderDeliveredPayload,
      'confirmedById' | 'orderCompleted'
    >,
  ): Promise<void> {
    const payload: SellerOrderShipmentPayload | SellerOrderDeliveredPayload = {
      sellerOrderId: s.id,
      orderId: order.id,
      orderNumber: order.orderNumber,
      buyerId: order.buyerId,
      sellerId: s.sellerId,
      carrier: s.carrier,
      trackingNumber: s.trackingNumber,
      ...delivery,
    };
    await this.outbox.enqueue(m, {
      aggregateType: 'SellerOrder',
      aggregateId: s.id,
      type,
      payload,
    });
  }

  private async toResponses(
    m: EntityManager,
    rows: SellerOrder[],
    forSeller: boolean,
  ): Promise<SellerOrderResponse[]> {
    if (!rows.length) return [];
    const orders = await m.find(Order, {
      where: { id: In(rows.map((r) => r.orderId)) },
    });
    const [sellers, items] = await Promise.all([
      this.mapper.sellers(
        m,
        rows.map((r) => r.sellerId),
      ),
      this.mapper.itemsBySellerOrder(
        m,
        rows.map((r) => r.id),
      ),
    ]);
    return rows.map((s) =>
      this.mapper.sellerOrder(
        s,
        orders.find((o) => o.id === s.orderId)!,
        sellers.get(s.sellerId)!,
        items.get(s.id) ?? [],
        forSeller,
      ),
    );
  }
}
