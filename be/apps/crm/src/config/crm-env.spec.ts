import { baseEnvSchema } from '@app/common';
import { crmEnvSchema } from './crm-env';

const schema = baseEnvSchema.keys({ PORT: 3005 }).keys(crmEnvSchema);
const base = {
  PORT: 3005,
  DATABASE_URL: 'postgresql://u:p@localhost:5432/crm_db',
  RABBITMQ_URL: 'amqp://localhost',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('crmEnvSchema: khóa ký link', () => {
  it('dev có khóa mặc định', () => {
    const res = schema.validate(base);
    expect(res.error).toBeUndefined();
    expect((res.value as Record<string, unknown>).CRM_LINK_SECRET).toBe(
      'dev-crm-link-secret-change-me',
    );
  });

  it('production bắt buộc đặt khóa riêng, đủ dài', () => {
    const prod = { ...base, NODE_ENV: 'production' };
    expect(schema.validate(prod).error).toBeDefined();
    expect(
      schema.validate({
        ...prod,
        CRM_LINK_SECRET: 'dev-crm-link-secret-change-me',
      }).error,
    ).toBeDefined();
    expect(
      schema.validate({ ...prod, CRM_LINK_SECRET: 'ngan-qua-1234567890' })
        .error,
    ).toBeDefined();
    expect(
      schema.validate({ ...prod, CRM_LINK_SECRET: 'k'.repeat(40) }).error,
    ).toBeUndefined();
  });
});
