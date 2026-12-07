import { ValueTransformer } from 'typeorm';

/** bigint (VND) <-> number. VND luôn nằm trong phạm vi số nguyên an toàn của JS. */
export const money: ValueTransformer = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v === null ? null : Number(v)),
};

export function formatVnd(n: number): string {
  return `${n.toLocaleString('vi-VN')} ₫`;
}
