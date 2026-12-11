import { BadRequestException } from '@nestjs/common';
import { ContactSource } from '../contacts/contact.entity';
import type { SegmentRule } from './segment.entity';

const NUM_OPS: Record<string, string> = {
  gte: '>=',
  lte: '<=',
  eq: '=',
  neq: '<>',
};

/**
 * Điều kiện nhóm động → SQL (AND giữa các điều kiện), tham số bắt đầu từ $<start>.
 * - total_spent / total_orders: so sánh số
 * - last_order_days: lte N = có mua trong N ngày gần đây; gte N = không mua trong N ngày (hoặc chưa mua)
 * - created_days: lte N = mới vào danh bạ trong N ngày
 * - source: eq / neq một nguồn · tag: eq = có nhãn, neq = không có nhãn
 */
export function rulesToSql(
  rules: SegmentRule[],
  start: number,
): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${start + params.length - 1}`;
  };
  for (const r of rules) {
    const num = Number(r.value);
    const needNum = () => {
      if (!Number.isFinite(num) || num < 0) {
        throw new BadRequestException(
          `Giá trị của điều kiện "${r.field}" phải là số không âm`,
        );
      }
      if (!['gte', 'lte', 'eq', 'neq'].includes(r.op))
        throw new BadRequestException('Phép so sánh không hợp lệ');
    };
    switch (r.field) {
      case 'total_spent':
      case 'total_orders':
        needNum();
        parts.push(`c.${r.field} ${NUM_OPS[r.op]} ${p(Math.floor(num))}`);
        break;
      case 'last_order_days':
        needNum();
        if (r.op === 'lte')
          parts.push(
            `c.last_order_at >= now() - make_interval(days => ${p(Math.floor(num))})`,
          );
        else if (r.op === 'gte')
          parts.push(
            `(c.last_order_at IS NULL OR c.last_order_at < now() - make_interval(days => ${p(Math.floor(num))}))`,
          );
        else
          throw new BadRequestException(
            '"Lần mua gần nhất" chỉ dùng "trong vòng" hoặc "quá"',
          );
        break;
      case 'created_days':
        needNum();
        if (r.op === 'lte')
          parts.push(
            `c.created_at >= now() - make_interval(days => ${p(Math.floor(num))})`,
          );
        else if (r.op === 'gte')
          parts.push(
            `c.created_at < now() - make_interval(days => ${p(Math.floor(num))})`,
          );
        else
          throw new BadRequestException(
            '"Ngày thêm" chỉ dùng "trong vòng" hoặc "quá"',
          );
        break;
      case 'source':
        if (!Object.values(ContactSource).includes(r.value as ContactSource)) {
          throw new BadRequestException('Nguồn không hợp lệ');
        }
        if (r.op === 'eq') parts.push(`c.source = ${p(r.value)}`);
        else if (r.op === 'neq') parts.push(`c.source <> ${p(r.value)}`);
        else
          throw new BadRequestException(
            'Nguồn chỉ dùng "là" hoặc "không phải"',
          );
        break;
      case 'tag': {
        const tag = String(r.value).trim().toLowerCase();
        if (!tag) throw new BadRequestException('Nhập nhãn');
        if (r.op === 'eq') parts.push(`${p(tag)} = ANY(c.tags)`);
        else if (r.op === 'neq') parts.push(`NOT (${p(tag)} = ANY(c.tags))`);
        else
          throw new BadRequestException('Nhãn chỉ dùng "có" hoặc "không có"');
        break;
      }
      default:
        throw new BadRequestException('Điều kiện không hợp lệ');
    }
  }
  return { sql: parts.length ? parts.join(' AND ') : 'TRUE', params };
}
