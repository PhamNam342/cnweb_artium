import { baseEnvSchema } from '@app/common';
import { commerceEnvSchema } from './commerce-env';

const schema = baseEnvSchema.keys({ PORT: 3003 }).keys(commerceEnvSchema);
const base = {
  PORT: 3003,
  DATABASE_URL: 'postgresql://u:p@localhost:5432/commerce_db',
  RABBITMQ_URL: 'amqp://localhost',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('commerceEnvSchema: thanh toán giả lập', () => {
  it('mặc định tắt', () => {
    const res = schema.validate(base);
    expect(res.error).toBeUndefined();
    expect((res.value as Record<string, unknown>).PAYMENT_MOCK_ENABLED).toBe(
      'false',
    );
  });

  it('cho bật khi dev', () => {
    const { error } = schema.validate({
      ...base,
      NODE_ENV: 'development',
      PAYMENT_MOCK_ENABLED: 'true',
    });
    expect(error).toBeUndefined();
  });

  it('cấm bật khi production', () => {
    const { error } = schema.validate({
      ...base,
      NODE_ENV: 'production',
      PAYMENT_MOCK_ENABLED: 'true',
    });
    expect(error?.message).toContain('bị cấm khi NODE_ENV=production');
  });
});
