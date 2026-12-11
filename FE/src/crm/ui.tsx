import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';

/**
 * Khung modal theo Figma "Create Event Modal" / "Invite to Event Modal": nền #fdfdfd, bo 32,
 * tiêu đề giữa 24px, thân cuộn, chân 2 nút (viền + xanh). Esc / bấm nền để đóng.
 */
export function CrmModal({
  title,
  desc,
  wide = false,
  overflow = false,
  onClose,
  onSubmit,
  foot,
  children,
}: {
  title: string;
  desc?: ReactNode;
  /** 800px như "Invite to Event Modal" (mặc định 600px như "Create Event Modal"). */
  wide?: boolean;
  /** Cho danh sách thả xuống tràn ra ngoài modal (thân modal không cuộn). */
  overflow?: boolean;
  onClose: () => void;
  onSubmit?: () => void;
  foot?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const inner = (
    <>
      <div className="ev-modal__head">
        <button type="button" className="ev-modal__close" aria-label="Đóng" onClick={onClose}>
          <Icon name="close" size={24} />
        </button>
      </div>
      <h2 className="ev-modal__title">{title}</h2>
      {desc && <p className="ev-modal__desc">{desc}</p>}
      <div className="ev-modal__body">{children}</div>
      {foot && <div className="ev-modal__foot">{foot}</div>}
    </>
  );
  const cls = ['ev-modal', wide && 'crm-modal--wide', overflow && 'crm-modal--overflow']
    .filter(Boolean)
    .join(' ');
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {onSubmit ? (
        <form
          className={cls}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {inner}
        </form>
      ) : (
        <div className={cls} role="dialog" aria-modal="true" aria-label={title}>
          {inner}
        </div>
      )}
    </div>
  );
}

/** Nhãn trường kiểu Figma: chữ hoa xám 12 đậm, dấu * đỏ khi bắt buộc. */
export function Field({
  label,
  htmlFor,
  required,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="ev-field">
      <label className="ev-field__label" htmlFor={htmlFor}>
        {label}
        {required && <span className="ev-field__req">*</span>}
      </label>
      {children}
      {hint && <span className="ev-field__hint">{hint}</span>}
    </div>
  );
}

/** Nút hủy + nút chính của chân modal (Figma: "Cancel" viền + "Send" xanh). */
export function ModalButtons({
  onCancel,
  busy,
  label,
  busyLabel = 'Đang lưu…',
  disabled,
  type = 'submit',
  onClick,
}: {
  onCancel: () => void;
  busy: boolean;
  label: string;
  busyLabel?: string;
  disabled?: boolean;
  type?: 'submit' | 'button';
  onClick?: () => void;
}) {
  return (
    <>
      <button type="button" className="btn btn--outline ev-modal__btn" onClick={onCancel}>
        Hủy
      </button>
      <button
        type={type}
        className="btn btn--primary ev-modal__btn"
        disabled={busy || disabled}
        onClick={onClick}
      >
        {busy ? busyLabel : label}
      </button>
    </>
  );
}

/**
 * Đầu trang theo Figma "Section Title" của trang Inventory: tiêu đề 20px ngoài thẻ,
 * nút viền xanh bo 32 bên phải. Có đường dẫn (12px) thì đặt phía trên.
 */
export function PageHead({
  title,
  crumbs,
  children,
}: {
  title?: string;
  crumbs?: { label: string; to?: string }[];
  children?: ReactNode;
}) {
  return (
    <>
      {crumbs && (
        <nav className="ev-crumbs" aria-label="Đường dẫn">
          {crumbs.map((c, i) =>
            i < crumbs.length - 1 ? (
              <span key={i} className="crm-crumb">
                <Link to={c.to ?? '#'}>{c.label}</Link>
                <Icon name="chevronRight" size={12} aria-hidden />
              </span>
            ) : (
              <span key={i} aria-current="page">
                {c.label}
              </span>
            ),
          )}
        </nav>
      )}
      {title && (
        <header className="crm-head">
          <h1 className="crm-head__title">{title}</h1>
          {children && <div className="crm-head__actions">{children}</div>}
        </header>
      )}
    </>
  );
}

/** Nút đầu trang (Figma "Buttons / Outlined / Small"): viền xanh, chữ xanh 14, icon 20. */
export function HeadButton({
  icon,
  to,
  onClick,
  children,
}: {
  icon: IconName;
  to?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const inner = (
    <>
      <Icon name={icon} size={20} aria-hidden />
      <span>{children}</span>
    </>
  );
  return to ? (
    <Link to={to} className="crm-hbtn">
      {inner}
    </Link>
  ) : (
    <button type="button" className="crm-hbtn" onClick={onClick}>
      {inner}
    </button>
  );
}

/** Tab viên (Figma "Tab"): 12px đậm, đang chọn nền xám nhạt. */
export function Tabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
}: {
  label: string;
  value: T;
  tabs: { id: T; label: string; count?: number }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="crm-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          className="crm-tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.count !== undefined && ` (${t.count})`}
        </button>
      ))}
    </div>
  );
}

/** Ô tìm (Figma "Input Field" trên thanh công cụ): rộng 300, cao 49, bo 24. */
export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="crm-search">
      <Icon name="search" size={24} aria-hidden />
      <input
        type="search"
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** Nút "Filters" (Figma "Filter chip") mở bảng lọc thả xuống. */
export function FilterChip({
  active,
  children,
}: {
  /** Số bộ lọc đang bật (hiện cạnh chữ). */
  active: number;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="crm-filter" ref={ref}>
      <button
        type="button"
        className="crm-filter__btn"
        aria-expanded={open}
        data-active={active > 0 || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="adjustments" size={14} aria-hidden />
        Bộ lọc{active > 0 && ` (${active})`}
      </button>
      {open && (
        <div className="crm-filter__panel" role="dialog" aria-label="Bộ lọc">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** Tiêu đề cột có mũi tên sắp xếp (Figma "Header Row": arrows-up-down 12px). */
export function SortHead({
  label,
  active,
  onClick,
  className,
}: {
  label: string;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  if (!onClick)
    return (
      <span role="columnheader" className={className}>
        {label}
      </span>
    );
  return (
    <span role="columnheader" className={className} aria-sort={active ? 'descending' : 'none'}>
      <button
        type="button"
        className="crm-sort"
        data-active={active || undefined}
        onClick={onClick}
      >
        {label}
        <Icon name="arrowsUpDown" size={12} aria-hidden />
      </button>
    </span>
  );
}

/** Thanh "・ N đã chọn" thay cho tab khi chọn dòng (Figma "# selected" + "Edit / Delete selected"). */
export function SelectedBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div className="crm-selected" role="region" aria-label="Thao tác với dòng đã chọn">
      <span className="crm-selected__count">・ {count} đã chọn</span>
      {children}
      <button type="button" className="crm-textbtn crm-textbtn--muted" onClick={onClear}>
        Bỏ chọn
      </button>
    </div>
  );
}

/** Nút chữ + icon trong thanh đã chọn (Figma "Button + Text"). */
export function TextButton({
  icon,
  danger,
  disabled,
  onClick,
  children,
}: {
  icon: IconName;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={danger ? 'crm-textbtn crm-textbtn--danger' : 'crm-textbtn'}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size={20} aria-hidden />
      {children}
    </button>
  );
}

/** Phân trang đơn giản: "1–20 / 134" + trước / sau. */
export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="crm-pager">
      <span className="ev-muted">
        {from}–{to} / {total}
      </span>
      <button
        type="button"
        className="ev-btn ev-btn--icon"
        aria-label="Trang trước"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <Icon name="arrowLeft" size={18} />
      </button>
      <button
        type="button"
        className="ev-btn ev-btn--icon"
        aria-label="Trang sau"
        disabled={to >= total}
        onClick={() => onPage(page + 1)}
      >
        <Icon name="chevronRight" size={18} />
      </button>
    </div>
  );
}

export function Tags({ tags }: { tags: string[] }) {
  if (!tags.length) return <span className="ev-muted">—</span>;
  return (
    <span className="crm-tags">
      {tags.slice(0, 3).map((t) => (
        <span key={t} className="crm-tag">
          {t}
        </span>
      ))}
      {tags.length > 3 && <span className="crm-tag crm-tag--more">+{tags.length - 3}</span>}
    </span>
  );
}

/** Nhãn trạng thái (Figma "ONGOING" / "SOLD": chấm màu + chữ hoa 10px trong khung viền). */
export function Badge({
  tone,
  children,
}: {
  tone: 'ok' | 'info' | 'warn' | 'muted' | 'danger';
  children: ReactNode;
}) {
  return (
    <span className="ev-label ev-label--status crm-badge" data-tone={tone}>
      {children}
    </span>
  );
}
