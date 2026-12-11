import {
  ArtworkSnapshotPayload,
  CatalogEvents,
  CommerceEvents,
  EventEnvelope,
  EventRegisteredPayload,
  IdentityEvents,
  InquiryStartedPayload,
  InvoicePaidPayload,
  OrderPaidPayload,
  SellerProfileUpsertedPayload,
  SocialEvents,
  UserRegisteredPayload,
  UserUpdatedPayload,
} from '@app/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { ContactSource } from '../contacts/contact.entity';

/** Trạng thái tác phẩm còn bán được (khớp catalog). */
const PUBLIC_STATUSES = ['published', 'sold_out'];

interface Touch {
  sellerId: string;
  userId: string | null;
  email: string;
  fullName: string | null;
  source: ContactSource;
  /** Có khi là giao dịch đã trả tiền: cộng vào chỉ số mua hàng. */
  purchase?: { amount: number; at: string };
}

/**
 * Áp event của các service khác vào CRM (gọi trong inbox.processOnce => mỗi event chỉ áp 1 lần):
 * - identity: user_summaries (email, tên, slug nghệ sĩ)
 * - catalog: artwork_summaries
 * - commerce.order.paid / invoice.paid: thêm hoặc cập nhật khách + cộng số đơn, tổng chi
 * - social.event.registered / inquiry.started: thêm khách (không đụng chỉ số mua)
 */
@Injectable()
export class ContactSyncService {
  private readonly logger = new Logger(ContactSyncService.name);

  async apply(m: EntityManager, e: EventEnvelope): Promise<void> {
    switch (e.type) {
      case IdentityEvents.UserRegistered:
      case IdentityEvents.UserUpdated: {
        const p = e.payload as UserRegisteredPayload | UserUpdatedPayload;
        await m.query(
          `INSERT INTO user_summaries (user_id, email, full_name, seller_slug, updated_at)
           VALUES ($1, lower($2), $3, NULL, $4)
           ON CONFLICT (user_id) DO UPDATE SET
             email = EXCLUDED.email, full_name = EXCLUDED.full_name, updated_at = EXCLUDED.updated_at
           WHERE user_summaries.updated_at <= EXCLUDED.updated_at`,
          [p.userId, p.email, p.fullName, e.occurredAt],
        );
        return;
      }
      case IdentityEvents.SellerProfileUpserted: {
        const p = e.payload as SellerProfileUpsertedPayload;
        // Chưa có dòng (event tài khoản chưa tới): chưa biết email => chờ event tài khoản, chỉ cập nhật slug
        await m.query(
          `UPDATE user_summaries SET seller_slug = $2, seller_active = $3 WHERE user_id = $1`,
          [p.sellerId, p.slug, p.ownerActive !== false],
        );
        return;
      }
      case CatalogEvents.ArtworkPublished:
      case CatalogEvents.ArtworkUpdated:
      case CatalogEvents.ArtworkArchived: {
        const p = e.payload as ArtworkSnapshotPayload;
        const status =
          e.type === CatalogEvents.ArtworkArchived ? 'archived' : p.status;
        await m.query(
          `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, price, status, is_public, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (artwork_id) DO UPDATE SET
             seller_id = EXCLUDED.seller_id, title = EXCLUDED.title,
             cover_image_url = EXCLUDED.cover_image_url, price = EXCLUDED.price,
             status = EXCLUDED.status, is_public = EXCLUDED.is_public, updated_at = EXCLUDED.updated_at
           WHERE artwork_summaries.updated_at <= EXCLUDED.updated_at`,
          [
            p.artworkId,
            p.sellerId,
            p.title,
            p.coverImageUrl,
            p.price,
            status,
            PUBLIC_STATUSES.includes(status),
            e.occurredAt,
          ],
        );
        return;
      }
      case CommerceEvents.OrderPaid: {
        const p = e.payload as OrderPaidPayload;
        const buyer = await this.user(m, p.buyerId);
        if (!buyer) return this.missing(p.buyerId, e.type);
        const bySeller = new Map<string, number>();
        for (const l of p.items) {
          bySeller.set(
            l.sellerId,
            (bySeller.get(l.sellerId) ?? 0) + l.unitPrice * l.quantity,
          );
        }
        for (const [sellerId, amount] of bySeller) {
          await this.touch(m, {
            sellerId,
            userId: p.buyerId,
            email: buyer.email,
            fullName: buyer.full_name,
            source: ContactSource.Purchase,
            purchase: { amount, at: p.paidAt },
          });
        }
        return;
      }
      case CommerceEvents.InvoicePaid: {
        const p = e.payload as InvoicePaidPayload;
        const buyer = p.buyerId ? await this.user(m, p.buyerId) : null;
        const email = (p.customerEmail ?? buyer?.email)?.toLowerCase();
        if (!email) return this.missing(p.buyerId ?? p.invoiceId, e.type);
        await this.touch(m, {
          sellerId: p.sellerId,
          userId: buyer && buyer.email === email ? p.buyerId : null,
          email,
          fullName: p.customerName ?? buyer?.full_name ?? null,
          source: ContactSource.Purchase,
          purchase: { amount: p.totalAmount, at: p.paidAt },
        });
        return;
      }
      case SocialEvents.EventRegistered:
      case SocialEvents.InquiryStarted: {
        const isEvent = e.type === SocialEvents.EventRegistered;
        const p = e.payload as EventRegisteredPayload & InquiryStartedPayload;
        const sellerId = isEvent ? p.organizerId : p.sellerId;
        const u = await this.user(m, p.userId);
        if (!u) return this.missing(p.userId, e.type);
        await this.touch(m, {
          sellerId,
          userId: p.userId,
          email: u.email,
          fullName: u.full_name,
          source: isEvent ? ContactSource.Event : ContactSource.Inquiry,
        });
        return;
      }
    }
  }

  /**
   * Thêm hoặc cập nhật khách. Tìm theo tài khoản trước (khách đổi email vẫn là 1 người), rồi theo email.
   * Giữ nguồn đầu tiên và trạng thái (khách đã hủy đăng ký vẫn hủy). Nghệ sĩ không tự thành khách của mình.
   */
  private async touch(m: EntityManager, t: Touch): Promise<void> {
    if (t.userId && t.userId === t.sellerId) return;
    const orders = t.purchase ? 1 : 0;
    const spent = t.purchase?.amount ?? 0;
    const at = t.purchase?.at ?? null;
    if (t.userId) {
      const [, n] = await m.query<[unknown, number]>(
        `UPDATE contacts SET
           full_name = COALESCE(full_name, $3),
           total_orders = total_orders + $4,
           total_spent = total_spent + $5,
           last_order_at = GREATEST(last_order_at, $6::timestamptz),
           updated_at = now()
         WHERE seller_id = $1 AND user_id = $2`,
        [t.sellerId, t.userId, t.fullName, orders, spent, at],
      );
      if (n > 0) return;
    }
    await m.query(
      `INSERT INTO contacts (seller_id, user_id, email, full_name, source, total_orders, total_spent, last_order_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (seller_id, email) DO UPDATE SET
         user_id = COALESCE(contacts.user_id, EXCLUDED.user_id),
         full_name = COALESCE(contacts.full_name, EXCLUDED.full_name),
         total_orders = contacts.total_orders + EXCLUDED.total_orders,
         total_spent = contacts.total_spent + EXCLUDED.total_spent,
         last_order_at = GREATEST(contacts.last_order_at, EXCLUDED.last_order_at),
         updated_at = now()`,
      [t.sellerId, t.userId, t.email, t.fullName, t.source, orders, spent, at],
    );
  }

  private async user(
    m: EntityManager,
    userId: string,
  ): Promise<{ email: string; full_name: string } | null> {
    const [u] = await m.query<{ email: string; full_name: string }[]>(
      `SELECT email, full_name FROM user_summaries WHERE user_id = $1`,
      [userId],
    );
    return u ?? null;
  }

  /** Chưa có email người dùng (projection chưa đồng bộ): bỏ qua; chạy `npm run sync:crm` để bù. */
  private missing(userId: string, type: string): void {
    this.logger.warn(
      `Bỏ qua ${type}: chưa có thông tin người dùng ${userId} (chạy sync:crm)`,
    );
  }
}
