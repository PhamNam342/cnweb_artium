import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DataSource,
  EntityManager,
  FindOptionsWhere,
  ILike,
  In,
} from 'typeorm';
import { SellerRef } from '../cart/cart.service';
import { ArtworkSummary } from '../catalog/catalog-projection.entities';
import { MIN_PAYABLE_AMOUNT } from '../common/limits';
import { formatVnd } from '../common/money';
import { OrderMapper, PaymentResponse } from '../orders/order.mapper';
import { Payment, PaymentStatus } from '../payments/payment.entities';
import { PaymentsService } from '../payments/payments.service';
import {
  InvoiceListQueryDto,
  InvoiceItemDto,
  SaveInvoiceDto,
} from './dto/invoice.dto';
import { Invoice, InvoiceItem, InvoiceStatus } from './invoice.entities';

export interface InvoiceItemResponse {
  id: string;
  artworkId: string | null;
  description: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

/** Phần khách xem được (trang thanh toán hóa đơn). */
export interface PublicInvoiceResponse {
  id: string;
  invoiceNumber: string;
  status: InvoiceStatus;
  seller: SellerRef;
  customerName: string;
  items: InvoiceItemResponse[];
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  note: string | null;
  dueAt: string | null;
  sentAt: string | null;
  paidAt: string | null;
  payment: PaymentResponse | null;
}

/** Nghệ sĩ xem: thêm email khách, link gửi khách, người đã trả. */
export interface InvoiceResponse extends PublicInvoiceResponse {
  customerEmail: string;
  buyerId: string | null;
  createdAt: string;
  payUrl: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Hóa đơn bán nhanh: nghệ sĩ lập (nháp) → gửi link cho khách → khách đăng nhập và trả qua cổng
 * thanh toán. Tiền hóa đơn được tính vào số dư rút của nghệ sĩ (trừ phí sàn) như đơn bán.
 */
@Injectable()
export class InvoicesService {
  private readonly webOrigin: string;

  constructor(
    private readonly dataSource: DataSource,
    private readonly mapper: OrderMapper,
    private readonly payments: PaymentsService,
    config: ConfigService,
  ) {
    this.webOrigin = config
      .get<string>('WEB_ORIGIN', 'http://localhost:5173')
      .replace(/\/$/, '');
  }

  async list(
    user: AuthUser,
    q: InvoiceListQueryDto,
  ): Promise<
    Page<InvoiceResponse> & {
      counts: Record<InvoiceStatus, number>;
      amounts: Record<InvoiceStatus, number>;
    }
  > {
    const repo = this.dataSource.getRepository(Invoice);
    const base: FindOptionsWhere<Invoice> = {
      sellerId: user.id,
      ...(q.status ? { status: q.status as InvoiceStatus } : {}),
    };
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const [rows, total] = await repo.findAndCount({
      where: like
        ? [
            { ...base, invoiceNumber: ILike(like) },
            { ...base, customerName: ILike(like) },
            { ...base, customerEmail: ILike(like) },
          ]
        : base,
      order: { createdAt: 'DESC' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    });
    const countRows = await repo
      .createQueryBuilder('i')
      .select('i.status', 'status')
      .addSelect('COUNT(*)::int', 'n')
      .addSelect('COALESCE(SUM(i.total_amount), 0)::bigint', 'amount')
      .where('i.seller_id = :id', { id: user.id })
      .groupBy('i.status')
      .getRawMany<{ status: InvoiceStatus; n: number; amount: string }>();
    const byStatus = (pick: (r: (typeof countRows)[number]) => number) =>
      Object.fromEntries(
        Object.values(InvoiceStatus).map((s) => {
          const row = countRows.find((r) => r.status === s);
          return [s, row ? pick(row) : 0];
        }),
      ) as Record<InvoiceStatus, number>;
    const items = await this.responses(this.dataSource.manager, rows);
    return {
      ...toPage(items, total, q),
      counts: byStatus((r) => r.n),
      amounts: byStatus((r) => Number(r.amount)),
    };
  }

  async get(user: AuthUser, id: string): Promise<InvoiceResponse> {
    const inv = await this.own(this.dataSource.manager, user, id);
    const [res] = await this.responses(this.dataSource.manager, [inv]);
    return res;
  }

  async create(user: AuthUser, dto: SaveInvoiceDto): Promise<InvoiceResponse> {
    const id = await this.dataSource.transaction(async (m) => {
      const lines = await this.lines(m, user.id, dto.items);
      const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
      const discount = this.discount(subtotal, dto.discountAmount ?? 0);
      const [{ n }] = await m.query<{ n: string }[]>(
        `SELECT nextval('invoice_number_seq') AS n`,
      );
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const inv = await m.save(
        m.create(Invoice, {
          invoiceNumber: `INV-${ymd}-${String(n).padStart(6, '0')}`,
          sellerId: user.id,
          customerName: dto.customerName,
          customerEmail: dto.customerEmail,
          status: InvoiceStatus.Draft,
          subtotalAmount: subtotal,
          discountAmount: discount,
          totalAmount: subtotal - discount,
          note: dto.note ?? null,
          dueAt: dto.dueAt ?? null,
        }),
      );
      await m.insert(
        InvoiceItem,
        lines.map((l) => ({ ...l, invoiceId: inv.id })),
      );
      return inv.id;
    });
    return this.get(user, id);
  }

  /** Sửa hóa đơn nháp (thay toàn bộ dòng hàng). */
  async update(
    user: AuthUser,
    id: string,
    dto: SaveInvoiceDto,
  ): Promise<InvoiceResponse> {
    await this.dataSource.transaction(async (m) => {
      const inv = await this.own(m, user, id, true);
      if (inv.status !== InvoiceStatus.Draft) {
        throw new BadRequestException('Chỉ sửa được hóa đơn nháp');
      }
      const lines = await this.lines(m, user.id, dto.items);
      const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
      const discount = this.discount(subtotal, dto.discountAmount ?? 0);
      Object.assign(inv, {
        customerName: dto.customerName,
        customerEmail: dto.customerEmail,
        subtotalAmount: subtotal,
        discountAmount: discount,
        totalAmount: subtotal - discount,
        note: dto.note ?? null,
        dueAt: dto.dueAt ?? null,
      });
      await m.save(inv);
      await m.delete(InvoiceItem, { invoiceId: inv.id });
      await m.insert(
        InvoiceItem,
        lines.map((l) => ({ ...l, invoiceId: inv.id })),
      );
    });
    return this.get(user, id);
  }

  /** Chốt hóa đơn và mở link thanh toán cho khách. */
  async send(user: AuthUser, id: string): Promise<InvoiceResponse> {
    await this.dataSource.transaction(async (m) => {
      const inv = await this.own(m, user, id, true);
      if (inv.status !== InvoiceStatus.Draft) {
        throw new BadRequestException('Hóa đơn đã được gửi');
      }
      if (inv.totalAmount < MIN_PAYABLE_AMOUNT) {
        throw new BadRequestException(
          `Tổng hóa đơn phải từ ${formatVnd(MIN_PAYABLE_AMOUNT)}`,
        );
      }
      inv.status = InvoiceStatus.Sent;
      inv.sentAt = new Date();
      await m.save(inv);
    });
    return this.get(user, id);
  }

  async cancel(user: AuthUser, id: string): Promise<InvoiceResponse> {
    const pending = await this.dataSource.transaction(async (m) => {
      const inv = await this.own(m, user, id, true);
      if (
        inv.status !== InvoiceStatus.Draft &&
        inv.status !== InvoiceStatus.Sent
      ) {
        throw new BadRequestException(
          'Chỉ hủy được hóa đơn nháp hoặc chưa thanh toán',
        );
      }
      inv.status = InvoiceStatus.Cancelled;
      await m.save(inv);
      const p = await m.findOne(Payment, {
        where: { invoiceId: inv.id, status: PaymentStatus.Pending },
      });
      if (p) {
        p.status = PaymentStatus.Cancelled;
        await m.save(p);
      }
      return p;
    });
    await this.payments.cancelLink(pending, 'Nghệ sĩ hủy hóa đơn');
    return this.get(user, id);
  }

  /** Khách xem hóa đơn qua link (cần đăng nhập để trả; xem thì không). Nháp => không tồn tại. */
  async publicView(id: string): Promise<PublicInvoiceResponse> {
    const inv = await this.dataSource
      .getRepository(Invoice)
      .findOne({ where: { id } });
    if (!inv || inv.status === InvoiceStatus.Draft) {
      throw new NotFoundException('Không tìm thấy hóa đơn');
    }
    const [res] = await this.responses(this.dataSource.manager, [inv]);
    return {
      id: res.id,
      invoiceNumber: res.invoiceNumber,
      status: res.status,
      seller: res.seller,
      customerName: res.customerName,
      items: res.items,
      subtotalAmount: res.subtotalAmount,
      discountAmount: res.discountAmount,
      totalAmount: res.totalAmount,
      note: res.note,
      dueAt: res.dueAt,
      sentAt: res.sentAt,
      paidAt: res.paidAt,
      payment: res.payment,
    };
  }

  /** Khách bấm "Thanh toán": tạo (hoặc dùng lại) link thanh toán. */
  async pay(user: AuthUser, id: string): Promise<PublicInvoiceResponse> {
    await this.dataSource.transaction(async (m) => {
      const inv = await m.findOne(Invoice, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!inv || inv.status === InvoiceStatus.Draft) {
        throw new NotFoundException('Không tìm thấy hóa đơn');
      }
      if (inv.sellerId === user.id) {
        throw new BadRequestException(
          'Không thể tự thanh toán hóa đơn của mình',
        );
      }
      if (inv.status === InvoiceStatus.Paid) {
        throw new BadRequestException('Hóa đơn đã được thanh toán');
      }
      if (inv.status !== InvoiceStatus.Sent) {
        throw new BadRequestException('Hóa đơn đã bị hủy');
      }
      if (inv.buyerId && inv.buyerId !== user.id) {
        const busy = await m.exists(Payment, {
          where: { invoiceId: inv.id, status: PaymentStatus.Pending },
        });
        if (busy) {
          throw new BadRequestException(
            'Hóa đơn đang được người khác thanh toán, thử lại sau ít phút',
          );
        }
      }
      inv.buyerId = user.id;
      await m.save(inv);
    });
    await this.payments.createForInvoice(id);
    return this.publicView(id);
  }

  /** Khách quay về từ PayOS: hỏi lại trạng thái (khi webhook không tới được máy local). */
  async refresh(user: AuthUser, id: string): Promise<PublicInvoiceResponse> {
    await this.payments.refreshInvoice(user, id);
    return this.publicView(id);
  }

  private async own(
    m: EntityManager,
    user: AuthUser,
    id: string,
    lock = false,
  ): Promise<Invoice> {
    const inv = await m.findOne(Invoice, {
      where: { id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!inv) throw new NotFoundException('Không tìm thấy hóa đơn');
    if (inv.sellerId !== user.id)
      throw new ForbiddenException('Không phải hóa đơn của bạn');
    return inv;
  }

  /** Dòng hàng: tác phẩm (nếu có) phải là của chính nghệ sĩ. */
  private async lines(
    m: EntityManager,
    sellerId: string,
    items: InvoiceItemDto[],
  ): Promise<Omit<InvoiceItem, 'id' | 'invoiceId' | 'invoice'>[]> {
    const ids = items.flatMap((i) => (i.artworkId ? [i.artworkId] : []));
    const artworks = ids.length
      ? await m.find(ArtworkSummary, { where: { artworkId: In(ids) } })
      : [];
    return items.map((i) => {
      if (i.artworkId) {
        const a = artworks.find((x) => x.artworkId === i.artworkId);
        if (!a || a.sellerId !== sellerId) {
          throw new BadRequestException(
            'Chỉ gắn được tác phẩm của chính bạn vào hóa đơn',
          );
        }
      }
      return {
        artworkId: i.artworkId ?? null,
        description: i.description,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        lineTotal: i.unitPrice * i.quantity,
      };
    });
  }

  private discount(subtotal: number, discount: number): number {
    if (discount > subtotal) {
      throw new BadRequestException(
        'Giảm giá không được lớn hơn tổng tiền hàng',
      );
    }
    return discount;
  }

  private async responses(
    m: EntityManager,
    rows: Invoice[],
  ): Promise<InvoiceResponse[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [items, payments, sellers] = await Promise.all([
      m.find(InvoiceItem, { where: { invoiceId: In(ids) } }),
      m.find(Payment, {
        where: { invoiceId: In(ids) },
        order: { createdAt: 'DESC' },
      }),
      this.mapper.sellers(
        m,
        rows.map((r) => r.sellerId),
      ),
    ]);
    return rows.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      status: inv.status,
      seller: sellers.get(inv.sellerId)!,
      customerName: inv.customerName,
      customerEmail: inv.customerEmail,
      buyerId: inv.buyerId,
      items: items
        .filter((i) => i.invoiceId === inv.id)
        .map((i) => ({
          id: i.id,
          artworkId: i.artworkId,
          description: i.description,
          unitPrice: i.unitPrice,
          quantity: i.quantity,
          lineTotal: i.lineTotal,
        })),
      subtotalAmount: inv.subtotalAmount,
      discountAmount: inv.discountAmount,
      totalAmount: inv.totalAmount,
      note: inv.note,
      dueAt: iso(inv.dueAt),
      sentAt: iso(inv.sentAt),
      paidAt: iso(inv.paidAt),
      createdAt: inv.createdAt.toISOString(),
      payUrl: `${this.webOrigin}/invoices/${inv.id}`,
      payment: this.mapper.payment(
        payments.find((p) => p.invoiceId === inv.id) ?? null,
      ),
    }));
  }
}
