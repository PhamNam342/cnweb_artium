import { BadRequestException } from '@nestjs/common';
import { rulesToSql } from './segment-rules';

describe('rulesToSql', () => {
  it('AND các điều kiện, tham số đánh số từ vị trí bắt đầu', () => {
    const r = rulesToSql(
      [
        { field: 'total_spent', op: 'gte', value: 1_000_000 },
        { field: 'tag', op: 'eq', value: ' VIP ' },
        { field: 'last_order_days', op: 'lte', value: 30 },
      ],
      2,
    );
    expect(r.sql).toBe(
      'c.total_spent >= $2 AND $3 = ANY(c.tags) AND c.last_order_at >= now() - make_interval(days => $4)',
    );
    expect(r.params).toEqual([1_000_000, 'vip', 30]);
  });

  it('"quá N ngày không mua" gồm cả khách chưa mua lần nào', () => {
    expect(
      rulesToSql([{ field: 'last_order_days', op: 'gte', value: 90 }], 1).sql,
    ).toContain('c.last_order_at IS NULL OR');
  });

  it('không có điều kiện => TRUE', () => {
    expect(rulesToSql([], 1)).toEqual({ sql: 'TRUE', params: [] });
  });

  it.each([
    [{ field: 'total_orders', op: 'gte', value: -1 }],
    [{ field: 'total_orders', op: 'gte', value: 'abc' }],
    [{ field: 'source', op: 'eq', value: 'hack' }],
    [{ field: 'source', op: 'gte', value: 'manual' }],
    [{ field: 'created_days', op: 'eq', value: 3 }],
    [{ field: 'nope', op: 'eq', value: 1 }],
  ])('từ chối điều kiện sai %j', (rule) => {
    expect(() => rulesToSql([rule as never], 1)).toThrow(BadRequestException);
  });
});
