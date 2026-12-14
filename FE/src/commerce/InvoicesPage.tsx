import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { artworksApi } from '../artworks/artworks-api';
import { Icon } from '../components/Icon';
import { ApiError } from '../lib/api';
import { Pager } from '../crm/ui';
import { invoicesApi, type InvoicePage } from './commerce-api';
import { formatDate, formatDateTime, INVOICE_LABEL, vnd } from './labels';
import { MoneyInput } from './MoneyInput';
import type { Invoice, InvoiceInput, InvoiceStatus } from './types';

const INVOICE_PAGE_SIZE = 20;

const TABS: { id: InvoiceStatus | 'all'; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'draft', label: 'Nháp' },
  { id: 'sent', label: 'Chờ thanh toán' },
  { id: 'paid', label: 'Đã thanh toán' },
  { id: 'cancelled', label: 'Đã hủy' },
];

/** Hóa đơn bán nhanh của nghệ sĩ: lập, gửi link cho khách, theo dõi thanh toán. */
export function InvoicesPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<InvoiceStatus | 'all'>('all');
  const [data, setData] = useState<InvoicePage | null>(null);
  const [now, setNow] = useState(0);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Gõ xong 300ms mới tìm (tìm trên server, mọi trang).
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const ctrl = new AbortController();
    invoicesApi
      .list(
        { status: tab === 'all' ? undefined : tab, q: search, page, pageSize: INVOICE_PAGE_SIZE },
        ctrl.signal,
      )
      .then(
        (res) => {
          setData(res);
          setNow(Date.now());
          setError(null);
        },
        (e: unknown) => {
          if (!ctrl.signal.aborted)
            setError(e instanceof ApiError ? e.message : 'Không tải được hóa đơn');
        },
      );
    return () => ctrl.abort();
  }, [tab, search, page]);

  async function copyLink(inv: Invoice) {
    try {
      await navigator.clipboard.writeText(inv.payUrl);
      setCopied(inv.id);
      setTimeout(() => setCopied((c) => (c === inv.id ? null : c)), 1500);
    } catch {
      setError('Trình duyệt không cho sao chép, hãy mở hóa đơn để copy link');
    }
  }

  const q = search;
  const rows = data?.items ?? [];

  return (
    <div className="commerce-page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Hóa đơn</h1>
        </div>
        <Link to="/studio/invoices/new" className="btn btn--primary">
          <Icon name="plus" size={16} aria-hidden />
          Tạo hóa đơn
        </Link>
      </header>

      {data && (
        <div className="stat-grid stat-grid--3">
          <div className="stat-card stat-card--main">
            <span>Đang chờ khách trả</span>
            <strong>{vnd(data.amounts.sent)}</strong>
            <small>{data.counts.sent} hóa đơn đã gửi</small>
          </div>
          <div className="stat-card">
            <span>Đã thu</span>
            <strong>{vnd(data.amounts.paid)}</strong>
            <small>{data.counts.paid} hóa đơn</small>
          </div>
          <div className="stat-card">
            <span>Bản nháp</span>
            <strong>{data.counts.draft}</strong>
            <small>Chưa gửi cho khách</small>
          </div>
        </div>
      )}

      <div className="panel invoice-panel">
        <div className="list-toolbar">
          <div className="tabs" role="tablist" aria-label="Trạng thái hóa đơn">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="tab"
                aria-selected={tab === t.id}
                onClick={() => {
                  setTab(t.id);
                  setPage(1);
                }}
              >
                {t.label}
                {t.id !== 'all' && data && data.counts[t.id] > 0 && (
                  <span className={t.id === 'sent' ? 'tab__count' : 'tab__count tab__count--muted'}>
                    {data.counts[t.id]}
                  </span>
                )}
              </button>
            ))}
          </div>
          <label className="list-search">
            <Icon name="search" size={16} aria-hidden />
            <input
              type="search"
              className="input input--search"
              placeholder="Tìm số hóa đơn, tên hoặc email khách"
              aria-label="Tìm hóa đơn"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>

        {error && (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        )}
        {!data ? (
          <p className="field__hint">Đang tải…</p>
        ) : rows.length === 0 ? (
          <div className="empty invoice-empty">
            <Icon name="invoice" size={32} aria-hidden />
            <p className="empty__title">
              {q ? 'Không có hóa đơn nào khớp tìm kiếm.' : 'Chưa có hóa đơn nào.'}
            </p>
            {!q && tab === 'all' && (
              <Link to="/studio/invoices/new" className="btn btn--outline btn--sm">
                Lập hóa đơn đầu tiên
              </Link>
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table invoice-table">
              <thead>
                <tr>
                  <th>Hóa đơn</th>
                  <th>Khách</th>
                  <th>Ngày</th>
                  <th className="num">Tổng</th>
                  <th>Trạng thái</th>
                  <th aria-label="Thao tác" />
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => {
                  const overdue =
                    i.status === 'sent' &&
                    !!i.dueAt &&
                    now > 0 &&
                    new Date(i.dueAt).getTime() < now;
                  const open = () => navigate(`/studio/invoices/${i.id}`);
                  return (
                    <tr key={i.id} className="row-link" onClick={open}>
                      <td>
                        <Link
                          to={`/studio/invoices/${i.id}`}
                          className="invoice-no"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {i.invoiceNumber}
                        </Link>
                        <small className="cell-sub">
                          {i.items.length} mục · {i.items[0]?.description ?? ''}
                        </small>
                      </td>
                      <td>
                        <div className="person-cell">
                          <span className="avatar-initial" aria-hidden>
                            {i.customerName.trim().charAt(0).toUpperCase()}
                          </span>
                          <div>
                            {i.customerName}
                            <small className="cell-sub">{i.customerEmail}</small>
                          </div>
                        </div>
                      </td>
                      <td className="nowrap">
                        {dateLabel(i)}
                        {i.dueAt && i.status === 'sent' && (
                          <small className={overdue ? 'cell-sub cell-sub--danger' : 'cell-sub'}>
                            {overdue ? 'Quá hạn ' : 'Hạn '}
                            {formatDate(i.dueAt)}
                          </small>
                        )}
                      </td>
                      <td className="num">
                        <strong>{vnd(i.totalAmount)}</strong>
                        {i.discountAmount > 0 && (
                          <small className="cell-sub">Giảm {vnd(i.discountAmount)}</small>
                        )}
                      </td>
                      <td>
                        <span className="status-pill" data-status={i.status}>
                          {INVOICE_LABEL[i.status]}
                        </span>
                      </td>
                      <td className="row-actions">
                        {i.status === 'sent' && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Sao chép link thanh toán"
                            aria-label={`Sao chép link thanh toán ${i.invoiceNumber}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void copyLink(i);
                            }}
                          >
                            <Icon name={copied === i.id ? 'check' : 'link'} size={16} aria-hidden />
                          </button>
                        )}
                        <Icon name="chevronRight" size={16} className="row-chevron" aria-hidden />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <Pager page={page} pageSize={INVOICE_PAGE_SIZE} total={data.total} onPage={setPage} />
        )}
      </div>
    </div>
  );
}

function dateLabel(i: Invoice): string {
  if (i.paidAt) return `Thu ${formatDate(i.paidAt)}`;
  if (i.sentAt) return `Gửi ${formatDate(i.sentAt)}`;
  return `Tạo ${formatDate(i.createdAt)}`;
}

interface Row {
  key: number;
  artworkId: string;
  description: string;
  unitPrice: number | null;
  quantity: number;
}

/** State gửi sang /studio/invoices/new từ trang tác phẩm. */
interface InvoiceArtworkPrefill {
  id: string;
  title: string;
  price: number | null;
}

let rowKey = 0;
const blankRow = (): Row => ({
  key: ++rowKey,
  artworkId: '',
  description: '',
  unitPrice: null,
  quantity: 1,
});

/** Lập / sửa hóa đơn nháp; hóa đơn đã gửi thì xem chi tiết, sao chép link, hủy. */
export function InvoiceEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [inv, setInv] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    invoicesApi.get(id, ctrl.signal).then(
      (x) => {
        setInv(x);
        setLoading(false);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted) {
          setError(e instanceof ApiError ? e.message : 'Không tải được hóa đơn');
          setLoading(false);
        }
      },
    );
    return () => ctrl.abort();
  }, [id]);

  if (loading) {
    return (
      <div className="page-center" style={{ minHeight: 240 }} role="status">
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }
  if (id && !inv) return <p className="alert alert--error">{error}</p>;
  if (inv && inv.status !== 'draft') return <InvoiceDetail inv={inv} onChange={setInv} />;
  return (
    <InvoiceForm
      key={inv?.id ?? 'new'}
      initial={inv}
      onSaved={(x, sent) => {
        if (sent || !id) navigate(`/studio/invoices/${x.id}`, { replace: true });
        setInv(x);
      }}
    />
  );
}

function InvoiceForm({
  initial,
  onSaved,
}: {
  initial: Invoice | null;
  onSaved: (inv: Invoice, sent: boolean) => void;
}) {
  const [name, setName] = useState(initial?.customerName ?? '');
  const [email, setEmail] = useState(initial?.customerEmail ?? '');
  // Mở từ nút "Tạo hóa đơn" ở trang tác phẩm => điền sẵn dòng đầu bằng tác phẩm đó
  const prefill = (useLocation().state as { artwork?: InvoiceArtworkPrefill } | null)?.artwork;
  const [rows, setRows] = useState<Row[]>(() =>
    initial
      ? initial.items.map((i) => ({
          key: ++rowKey,
          artworkId: i.artworkId ?? '',
          description: i.description,
          unitPrice: i.unitPrice,
          quantity: i.quantity,
        }))
      : prefill
        ? [
            {
              ...blankRow(),
              artworkId: prefill.id,
              description: prefill.title,
              unitPrice: prefill.price,
            },
          ]
        : [blankRow()],
  );
  const [discount, setDiscount] = useState<number | null>(initial?.discountAmount || null);
  const [note, setNote] = useState(initial?.note ?? '');
  const [dueAt, setDueAt] = useState(initial?.dueAt?.slice(0, 10) ?? '');
  const [artworks, setArtworks] = useState<{ id: string; title: string; price: number | null }[]>(
    [],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    artworksApi.listMine({ status: 'published', pageSize: 50 }, ctrl.signal).then(
      (p) => setArtworks(p.items.map((a) => ({ id: a.id, title: a.title, price: a.price }))),
      () => undefined,
    );
    return () => ctrl.abort();
  }, []);

  const subtotal = rows.reduce((n, r) => n + (r.unitPrice ?? 0) * r.quantity, 0);
  const total = subtotal - (discount ?? 0);
  const patch = (key: number, p: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  async function save(send: boolean, e?: FormEvent) {
    e?.preventDefault();
    if (name.trim().length < 2) return setError('Vui lòng nhập tên khách');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Email khách không hợp lệ');
    if (rows.some((r) => !r.description.trim() || r.unitPrice === null))
      return setError('Mỗi dòng cần mô tả và đơn giá');
    if ((discount ?? 0) > subtotal) return setError('Giảm giá lớn hơn tổng tiền hàng');
    const body: InvoiceInput = {
      customerName: name.trim(),
      customerEmail: email.trim(),
      items: rows.map((r) => ({
        artworkId: r.artworkId || null,
        description: r.description.trim(),
        unitPrice: r.unitPrice ?? 0,
        quantity: r.quantity,
      })),
      discountAmount: discount ?? 0,
      note: note.trim() || null,
      dueAt: dueAt ? new Date(`${dueAt}T23:59:59`).toISOString() : null,
    };
    setBusy(true);
    setError(null);
    try {
      let inv = initial
        ? await invoicesApi.update(initial.id, body)
        : await invoicesApi.create(body);
      if (send) inv = await invoicesApi.send(inv.id);
      onSaved(inv, send);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được hóa đơn');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="commerce-page" onSubmit={(e) => void save(false, e)} noValidate>
      <header className="page-head">
        <div>
          <p className="field__hint">
            <Link to="/studio/invoices">← Hóa đơn</Link>
          </p>
          <h1 className="page-head__title">
            {initial ? `Hóa đơn ${initial.invoiceNumber}` : 'Tạo hóa đơn'}
          </h1>
          <p className="page-head__desc">
            Hóa đơn nháp chỉ bạn thấy. Gửi đi thì khách mới trả được.
          </p>
        </div>
      </header>
      <div className="checkout-layout">
        <div className="checkout-layout__main">
          <section className="order-card">
            <h2 className="order-card__seller">Khách hàng</h2>
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Tên khách</span>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="field">
                <span className="field__label">Email</span>
                <input
                  className="input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            </div>
          </section>
          <section className="order-card">
            <h2 className="order-card__seller">Dòng hàng</h2>
            <ul className="invoice-rows">
              {rows.map((r, idx) => (
                <li key={r.key} className="invoice-row">
                  <label className="field invoice-row__artwork">
                    <span className="field__label">Tác phẩm</span>
                    <select
                      className="input"
                      value={r.artworkId}
                      onChange={(e) => {
                        const a = artworks.find((x) => x.id === e.target.value);
                        patch(r.key, {
                          artworkId: e.target.value,
                          ...(a
                            ? {
                                description: r.description || a.title,
                                unitPrice: r.unitPrice ?? a.price,
                              }
                            : {}),
                        });
                      }}
                    >
                      <option value="">Không (dịch vụ)</option>
                      {artworks.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field invoice-row__desc">
                    <span className="field__label">Mô tả</span>
                    <input
                      className="input"
                      maxLength={500}
                      value={r.description}
                      onChange={(e) => patch(r.key, { description: e.target.value })}
                    />
                  </label>
                  <div className="field invoice-row__price">
                    <span className="field__label">Đơn giá</span>
                    <MoneyInput
                      value={r.unitPrice}
                      onChange={(v) => patch(r.key, { unitPrice: v })}
                      ariaLabel={`Đơn giá dòng ${idx + 1}`}
                    />
                  </div>
                  <label className="field invoice-row__qty">
                    <span className="field__label">SL</span>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={99}
                      value={r.quantity}
                      onChange={(e) =>
                        patch(r.key, {
                          quantity: Math.max(1, Math.min(99, Number(e.target.value) || 1)),
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="icon-btn invoice-row__remove"
                    aria-label={`Xóa dòng ${idx + 1}`}
                    disabled={rows.length === 1}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn btn--outline btn--sm"
              disabled={rows.length >= 20}
              onClick={() => setRows((rs) => [...rs, blankRow()])}
            >
              + Thêm dòng
            </button>
          </section>
          <section className="order-card">
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Hạn thanh toán (không bắt buộc)</span>
                <input
                  className="input"
                  type="date"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                />
              </label>
              <div className="field">
                <span className="field__label">Giảm giá</span>
                <MoneyInput value={discount} onChange={setDiscount} ariaLabel="Giảm giá" />
              </div>
              <label className="field form-grid__wide">
                <span className="field__label">Ghi chú cho khách</span>
                <textarea
                  className="input"
                  rows={2}
                  maxLength={2000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            </div>
          </section>
        </div>
        <aside className="summary-card">
          <h2>Tổng hóa đơn</h2>
          <dl>
            <div>
              <dt>Tiền hàng</dt>
              <dd>{vnd(subtotal)}</dd>
            </div>
            {(discount ?? 0) > 0 && (
              <div className="summary-card__discount">
                <dt>Giảm giá</dt>
                <dd>−{vnd(discount ?? 0)}</dd>
              </div>
            )}
            <div className="summary-card__total">
              <dt>Khách trả</dt>
              <dd>{vnd(Math.max(0, total))}</dd>
            </div>
          </dl>
          {error && (
            <p className="alert alert--error" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            className="btn btn--primary btn--block"
            disabled={busy}
            onClick={() => void save(true)}
          >
            Lưu và gửi cho khách
          </button>
          <button type="submit" className="btn btn--outline btn--block" disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lưu nháp'}
          </button>
        </aside>
      </div>
    </form>
  );
}

function InvoiceDetail({ inv, onChange }: { inv: Invoice; onChange: (i: Invoice) => void }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(inv.payUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Trình duyệt không cho sao chép, hãy chọn và copy link bên dưới');
    }
  }

  async function cancel() {
    if (!window.confirm(`Hủy hóa đơn ${inv.invoiceNumber}? Khách sẽ không trả được nữa.`)) return;
    try {
      onChange(await invoicesApi.cancel(inv.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không hủy được');
    }
  }

  return (
    <div className="commerce-page">
      <header className="page-head">
        <div>
          <p className="field__hint">
            <Link to="/studio/invoices">← Hóa đơn</Link>
          </p>
          <h1 className="page-head__title">Hóa đơn {inv.invoiceNumber}</h1>
          <p className="page-head__desc">
            {inv.customerName} · {inv.customerEmail}
          </p>
        </div>
        <span className="status-pill" data-status={inv.status}>
          {INVOICE_LABEL[inv.status]}
        </span>
      </header>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {inv.status === 'sent' && (
        <div className="pay-panel pay-panel--action">
          <div>
            <strong>Gửi link này cho khách để thanh toán</strong>
            <p className="field__hint invoice-link">{inv.payUrl}</p>
          </div>
          <div className="pay-panel__actions">
            <button type="button" className="btn btn--primary" onClick={() => void copy()}>
              {copied ? 'Đã sao chép' : 'Sao chép link'}
            </button>
            <button type="button" className="btn-link" onClick={() => void cancel()}>
              Hủy hóa đơn
            </button>
          </div>
        </div>
      )}
      {inv.status === 'paid' && inv.paidAt && (
        <p className="alert alert--success">
          Khách đã thanh toán lúc {formatDateTime(inv.paidAt)}. Tiền được tính vào mục Doanh thu.
        </p>
      )}
      <InvoiceSheet inv={inv} />
    </div>
  );
}

/** Bảng chi tiết hóa đơn dùng chung cho nghệ sĩ và khách. */
export function InvoiceSheet({
  inv,
}: {
  inv: Pick<
    Invoice,
    'items' | 'subtotalAmount' | 'discountAmount' | 'totalAmount' | 'note' | 'dueAt'
  >;
}) {
  return (
    <section className="order-card">
      <ul className="line-list">
        {inv.items.map((i) => (
          <li key={i.id} className="line line--plain">
            <div className="line__body">
              <span className="line__title">{i.description}</span>
              <span className="line__price">
                {vnd(i.unitPrice)}
                {i.quantity > 1 && ` × ${i.quantity}`}
              </span>
            </div>
            <span className="line__total">{vnd(i.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <dl className="invoice-totals">
        <div>
          <dt>Tiền hàng</dt>
          <dd>{vnd(inv.subtotalAmount)}</dd>
        </div>
        {inv.discountAmount > 0 && (
          <div>
            <dt>Giảm giá</dt>
            <dd>−{vnd(inv.discountAmount)}</dd>
          </div>
        )}
        <div className="invoice-totals__total">
          <dt>Tổng thanh toán</dt>
          <dd>{vnd(inv.totalAmount)}</dd>
        </div>
      </dl>
      {inv.dueAt && <p className="field__hint">Hạn thanh toán: {formatDate(inv.dueAt)}</p>}
      {inv.note && <p className="invoice-note">{inv.note}</p>}
    </section>
  );
}
