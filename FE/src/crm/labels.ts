import { formatDateTime } from '../commerce/labels';
import type {
  Campaign,
  CampaignStatus,
  ContactSource,
  ContactStatus,
  PrivateViewStatus,
  RecipientStatus,
  SegmentField,
  SegmentOp,
} from './types';

export const SOURCE_LABEL: Record<ContactSource, string> = {
  manual: 'Thêm tay',
  purchase: 'Mua hàng',
  event: 'Sự kiện',
  inquiry: 'Nhắn tin',
  import: 'Nhập file',
  website: 'Trang portfolio',
};

export const CONTACT_STATUS_LABEL: Record<ContactStatus, string> = {
  active: 'Nhận email',
  unsubscribed: 'Đã hủy đăng ký',
  bounced: 'Email lỗi',
};

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: 'Nháp',
  scheduled: 'Đã hẹn giờ',
  sending: 'Đang gửi',
  sent: 'Đã gửi',
  cancelled: 'Đã hủy',
};

export const RECIPIENT_STATUS_LABEL: Record<RecipientStatus, string> = {
  pending: 'Chờ gửi',
  sent: 'Đã gửi',
  failed: 'Lỗi',
  bounced: 'Bị trả về',
};

export const PV_STATUS_LABEL: Record<PrivateViewStatus, string> = {
  active: 'Đang mở',
  expired: 'Hết hạn',
  revoked: 'Đã thu hồi',
};

/** Điều kiện nhóm khách: nhãn + phép so sánh cho phép + kiểu giá trị. */
export const RULE_FIELDS: {
  field: SegmentField;
  label: string;
  ops: { op: SegmentOp; label: string }[];
  kind: 'money' | 'number' | 'days' | 'source' | 'tag';
}[] = [
  {
    field: 'total_spent',
    label: 'Tổng chi tiêu',
    ops: [
      { op: 'gte', label: 'từ' },
      { op: 'lte', label: 'tối đa' },
    ],
    kind: 'money',
  },
  {
    field: 'total_orders',
    label: 'Số đơn đã mua',
    ops: [
      { op: 'gte', label: 'từ' },
      { op: 'lte', label: 'tối đa' },
      { op: 'eq', label: 'đúng bằng' },
    ],
    kind: 'number',
  },
  {
    field: 'last_order_days',
    label: 'Lần mua gần nhất',
    ops: [
      { op: 'lte', label: 'trong vòng' },
      { op: 'gte', label: 'đã quá' },
    ],
    kind: 'days',
  },
  {
    field: 'created_days',
    label: 'Vào danh bạ',
    ops: [
      { op: 'lte', label: 'trong vòng' },
      { op: 'gte', label: 'đã quá' },
    ],
    kind: 'days',
  },
  {
    field: 'source',
    label: 'Nguồn',
    ops: [
      { op: 'eq', label: 'là' },
      { op: 'neq', label: 'không phải' },
    ],
    kind: 'source',
  },
  {
    field: 'tag',
    label: 'Nhãn',
    ops: [
      { op: 'eq', label: 'có' },
      { op: 'neq', label: 'không có' },
    ],
    kind: 'tag',
  },
];

/** "12%" — tỉ lệ trên tổng đã gửi; chưa gửi => "—". */
export function rate(part: number, total: number): string {
  if (!total) return '—';
  return `${Math.round((part / total) * 1000) / 10}%`;
}

/** Mô tả 1 điều kiện cho người đọc: "Tổng chi tiêu từ 5.000.000 ₫". */
export function ruleText(
  r: { field: SegmentField; op: SegmentOp; value: string | number },
  money: (n: number) => string,
): string {
  const f = RULE_FIELDS.find((x) => x.field === r.field);
  if (!f) return '';
  const op = f.ops.find((o) => o.op === r.op)?.label ?? r.op;
  const v =
    f.kind === 'money'
      ? money(Number(r.value))
      : f.kind === 'days'
        ? `${r.value} ngày`
        : f.kind === 'source'
          ? SOURCE_LABEL[r.value as ContactSource]
          : String(r.value);
  return `${f.label} ${op} ${v}`;
}

export const CAMPAIGN_TONE: Record<CampaignStatus, 'ok' | 'info' | 'warn' | 'muted' | 'danger'> = {
  draft: 'muted',
  scheduled: 'warn',
  sending: 'info',
  sent: 'ok',
  cancelled: 'danger',
};

/** Mốc thời gian đáng xem nhất của chiến dịch. */
export function campaignWhen(c: Campaign): string {
  if (c.status === 'sent' && c.sentAt) return `Gửi ${formatDateTime(c.sentAt)}`;
  if ((c.status === 'scheduled' || c.status === 'sending') && c.scheduledAt)
    return `Hẹn ${formatDateTime(c.scheduledAt)}`;
  return `Sửa ${formatDateTime(c.updatedAt)}`;
}

/** "vip, sơn mài" → ['vip', 'sơn mài'] (chữ thường, bỏ trùng). */
export function splitTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(',')
        .map((t) => t.trim().toLowerCase().replace(/\s+/g, ' '))
        .filter(Boolean),
    ),
  ].slice(0, 20);
}
