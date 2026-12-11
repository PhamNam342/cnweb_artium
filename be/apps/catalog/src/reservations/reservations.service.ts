import {
  CatalogEvents,
  InvoicePaidPayload,
  OrderCancelledPayload,
  OrderCreatedPayload,
  OrderPaidPayload,
  OrderRefundedPayload,
  ReservationProblem,
  ReservationResultPayload,
} from '@app/contracts';
import { OutboxService } from '@app/database';
import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { isPublic, syncSoldOut } from '../artworks/artwork-rules';
import { ArtworksService } from '../artworks/artworks.service';
import {
  ArtworkReservation,
  ReservationStatus,
} from '../artworks/entities/artwork-reservation.entity';
import { Artwork } from '../artworks/entities/artwork.entity';
import { ArtworkStatus, ListingType } from '../artworks/entities/artwork.enums';

/**
 * Giữ hàng cho đơn của commerce (chống bán trùng tác phẩm độc bản).
 * - order.created  : giữ TẤT CẢ hoặc KHÔNG giữ gì; trừ quantity_available; báo succeeded / failed.
 * - order.paid     : chốt (confirmed). Nếu lỡ đã nhả (hết hạn) mà vẫn còn hàng thì giữ lại.
 * - order.cancelled: nhả (released), trả lại số lượng.
 * - order.refunded : đơn đã trả tiền bị hoàn => trả lại kho các tác phẩm chưa gửi đi.
 * - invoice.paid   : hóa đơn bán nhanh đã trả => trừ kho (không qua giữ hàng).
 * Mọi hàm chạy trong transaction của inbox (idempotent theo event id).
 */
@Injectable()
export class ReservationsService {
  private readonly logger = new Logger(ReservationsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly artworks: ArtworksService,
  ) {}

  /** Khóa các tác phẩm theo thứ tự id để 2 đơn cùng lúc không deadlock. */
  private lockArtworks(m: EntityManager, ids: string[]): Promise<Artwork[]> {
    return m
      .getRepository(Artwork)
      .createQueryBuilder('a')
      .where('a.id IN (:...ids)', { ids: [...new Set(ids)] })
      .orderBy('a.id')
      .setLock('pessimistic_write')
      .withDeleted()
      .getMany();
  }

  async reserve(m: EntityManager, p: OrderCreatedPayload): Promise<void> {
    const existing = await m.count(ArtworkReservation, {
      where: { orderId: p.orderId },
    });
    if (existing > 0) return; // đã giữ ở lần nhận trước

    const artworks = await this.lockArtworks(
      m,
      p.items.map((i) => i.artworkId),
    );
    const byId = new Map(artworks.map((a) => [a.id, a]));
    const inactive = new Set(
      (
        await m.query<{ seller_id: string }[]>(
          `SELECT seller_id FROM seller_summaries WHERE seller_id = ANY($1) AND NOT is_active`,
          [artworks.map((a) => a.sellerId)],
        )
      ).map((r) => r.seller_id),
    );
    const problems: ReservationProblem[] = [];
    for (const item of p.items) {
      const a = byId.get(item.artworkId);
      const reason = !a
        ? 'Tác phẩm không tồn tại'
        : a.deletedAt
          ? 'Tác phẩm đã bị xóa'
          : a.moderationHiddenAt || inactive.has(a.sellerId)
            ? 'Tác phẩm không còn mở bán'
            : a.sellerId !== item.sellerId
              ? 'Thông tin người bán không khớp'
              : a.sellerId === p.buyerId
                ? 'Không thể mua tác phẩm của chính mình'
                : a.listingType !== ListingType.ForSale ||
                    a.status !== ArtworkStatus.Published
                  ? a.status === ArtworkStatus.SoldOut
                    ? 'Tác phẩm đã hết hàng'
                    : 'Tác phẩm không còn mở bán'
                  : Number(a.price) !== item.unitPrice
                    ? 'Giá tác phẩm vừa thay đổi'
                    : a.quantityAvailable < item.quantity
                      ? a.quantityAvailable === 0
                        ? 'Tác phẩm đã hết hàng'
                        : `Chỉ còn ${a.quantityAvailable} bản`
                      : null;
      if (reason) problems.push({ artworkId: item.artworkId, reason });
    }

    if (problems.length) {
      await this.result(m, CatalogEvents.ReservationFailed, {
        orderId: p.orderId,
        problems,
      });
      this.logger.log(
        `Không giữ được hàng cho đơn ${p.orderNumber}: ${problems.map((x) => x.reason).join('; ')}`,
      );
      return;
    }

    const expiresAt = new Date(p.expiresAt);
    for (const item of p.items) {
      const a = byId.get(item.artworkId)!;
      a.quantityAvailable -= item.quantity;
      syncSoldOut(a);
      await m.save(a);
      await m.insert(ArtworkReservation, {
        artworkId: a.id,
        orderId: p.orderId,
        quantity: item.quantity,
        status: ReservationStatus.Active,
        expiresAt,
      });
      await this.artworks.emit(m, a, CatalogEvents.ArtworkUpdated);
    }
    await this.result(m, CatalogEvents.ReservationSucceeded, {
      orderId: p.orderId,
    });
    this.logger.log(`Đã giữ hàng cho đơn ${p.orderNumber}`);
  }

  async confirm(m: EntityManager, p: OrderPaidPayload): Promise<void> {
    const rows = await m.find(ArtworkReservation, {
      where: { orderId: p.orderId },
      lock: { mode: 'pessimistic_write' },
    });
    for (const r of rows) {
      if (r.status === ReservationStatus.Confirmed) continue;
      if (r.status === ReservationStatus.Released) {
        // Đã nhả vì quá hạn nhưng người mua vẫn trả tiền: giữ lại nếu còn hàng
        const [a] = await this.lockArtworks(m, [r.artworkId]);
        if (!a || a.quantityAvailable < r.quantity) {
          this.logger.error(
            `Đơn ${p.orderNumber} đã thanh toán nhưng tác phẩm ${r.artworkId} không còn hàng — cần hoàn tiền thủ công`,
          );
          continue;
        }
        a.quantityAvailable -= r.quantity;
        syncSoldOut(a);
        await m.save(a);
        await this.artworks.emit(m, a, CatalogEvents.ArtworkUpdated);
      }
      r.status = ReservationStatus.Confirmed;
      await m.save(r);
    }
  }

  async release(m: EntityManager, orderId: string): Promise<number> {
    const rows = await m.find(ArtworkReservation, {
      where: { orderId, status: ReservationStatus.Active },
      lock: { mode: 'pessimistic_write' },
    });
    if (!rows.length) return 0;
    const artworks = await this.lockArtworks(
      m,
      rows.map((r) => r.artworkId),
    );
    const byId = new Map(artworks.map((a) => [a.id, a]));
    for (const r of rows) {
      r.status = ReservationStatus.Released;
      await m.save(r);
      const a = byId.get(r.artworkId);
      if (!a) continue;
      a.quantityAvailable = Math.min(
        a.quantityTotal,
        a.quantityAvailable + r.quantity,
      );
      syncSoldOut(a);
      await m.save(a);
      if (!a.deletedAt && isPublic(a.status)) {
        await this.artworks.emit(m, a, CatalogEvents.ArtworkUpdated);
      }
    }
    return rows.length;
  }

  cancel(m: EntityManager, p: OrderCancelledPayload): Promise<number> {
    return this.release(m, p.orderId);
  }

  /**
   * Lưới an toàn: nhả các giữ chỗ đã quá hạn (cộng thêm thời gian chờ) mà commerce chưa báo hủy
   * (VD: commerce tắt lúc hết hạn). Commerce vẫn là nơi chính hủy đơn quá hạn.
   */
  async releaseExpired(graceMs: number): Promise<number> {
    const orderIds = await this.dataSource
      .getRepository(ArtworkReservation)
      .createQueryBuilder('r')
      .select('DISTINCT r.order_id', 'orderId')
      .where('r.status = :s', { s: ReservationStatus.Active })
      .andWhere('r.expires_at < :t', { t: new Date(Date.now() - graceMs) })
      .limit(50)
      .getRawMany<{ orderId: string }>();
    let n = 0;
    for (const { orderId } of orderIds) {
      n += await this.dataSource.transaction((m) => this.release(m, orderId));
    }
    return n;
  }

  /** Dùng trong test / script: các giữ chỗ còn hiệu lực của một đơn. */
  activeFor(orderId: string): Promise<ArtworkReservation[]> {
    return this.dataSource.getRepository(ArtworkReservation).find({
      where: { orderId, status: In([ReservationStatus.Active]) },
    });
  }

  private result(
    m: EntityManager,
    type: string,
    payload: ReservationResultPayload,
  ): Promise<void> {
    return this.outbox.enqueue(m, {
      aggregateType: 'Order',
      aggregateId: payload.orderId,
      type,
      payload,
    });
  }

  /** Hoàn tiền đơn đã chốt: trả lại số lượng cho các tác phẩm chưa gửi đi. */
  async restock(m: EntityManager, p: OrderRefundedPayload): Promise<number> {
    const ids = p.restockItems.map((i) => i.artworkId);
    if (!ids.length) return 0;
    const rows = await m.find(ArtworkReservation, {
      where: {
        orderId: p.orderId,
        artworkId: In(ids),
        status: ReservationStatus.Confirmed,
      },
      lock: { mode: 'pessimistic_write' },
    });
    if (!rows.length) return 0;
    const artworks = await this.lockArtworks(
      m,
      rows.map((r) => r.artworkId),
    );
    const byId = new Map(artworks.map((a) => [a.id, a]));
    for (const r of rows) {
      r.status = ReservationStatus.Released;
      await m.save(r);
      const a = byId.get(r.artworkId);
      if (!a) continue;
      a.quantityAvailable = Math.min(
        a.quantityTotal,
        a.quantityAvailable + r.quantity,
      );
      syncSoldOut(a);
      await m.save(a);
      if (!a.deletedAt && isPublic(a.status)) {
        await this.artworks.emit(m, a, CatalogEvents.ArtworkUpdated);
      }
    }
    this.logger.log(
      `Hoàn tiền đơn ${p.orderNumber}: trả lại ${rows.length} tác phẩm`,
    );
    return rows.length;
  }

  /** Hóa đơn bán nhanh đã trả: trừ kho các tác phẩm trong hóa đơn (hết hàng => ghi log để xử lý). */
  async sellByInvoice(m: EntityManager, p: InvoicePaidPayload): Promise<void> {
    if (!p.items.length) return;
    const artworks = await this.lockArtworks(
      m,
      p.items.map((i) => i.artworkId),
    );
    const byId = new Map(artworks.map((a) => [a.id, a]));
    for (const item of p.items) {
      const a = byId.get(item.artworkId);
      if (!a || a.sellerId !== p.sellerId) continue;
      if (a.quantityAvailable < item.quantity) {
        this.logger.error(
          `Hóa đơn ${p.invoiceNumber}: tác phẩm ${a.id} chỉ còn ${a.quantityAvailable} bản — kiểm tra lại kho`,
        );
      }
      a.quantityAvailable = Math.max(0, a.quantityAvailable - item.quantity);
      syncSoldOut(a);
      await m.save(a);
      if (!a.deletedAt) {
        await this.artworks.emit(m, a, CatalogEvents.ArtworkUpdated);
      }
    }
  }
}
