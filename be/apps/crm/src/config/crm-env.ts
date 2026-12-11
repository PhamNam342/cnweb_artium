import * as Joi from 'joi';

const DEV_LINK_SECRET = 'dev-crm-link-secret-change-me';

export const crmEnvSchema: Joi.PartialSchemaMap = {
  EVENT_CONSUMERS_ENABLED: Joi.string().valid('true', 'false').default('true'),
  /** Địa chỉ web (link private view, trang hủy đăng ký). */
  WEB_ORIGIN: Joi.string().default('http://localhost:5173'),
  /** Địa chỉ API công khai (qua gateway): link theo dõi mở / click trong email. */
  PUBLIC_API_ORIGIN: Joi.string().default('http://localhost:3000'),
  /**
   * Khóa ký link private view, link theo dõi email và link hủy đăng ký.
   * Production bắt buộc đặt giá trị riêng (≥ 32 ký tự); đổi khóa => mọi link cũ hết hiệu lực.
   */
  CRM_LINK_SECRET: Joi.string()
    .min(16)
    .default(DEV_LINK_SECRET)
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.string().min(32).invalid(DEV_LINK_SECRET).required().messages({
        'any.invalid':
          'CRM_LINK_SECRET phải đặt giá trị riêng khi NODE_ENV=production',
      }),
    }),
  /** Bật job gửi chiến dịch email (tắt khi chạy test). */
  CAMPAIGN_WORKER_ENABLED: Joi.string().valid('true', 'false').default('true'),
  /** Số email gửi mỗi lượt của job (mỗi 10 giây). */
  CAMPAIGN_BATCH_SIZE: Joi.number().integer().min(1).max(500).default(50),
  /** Tối đa người nhận mỗi chiến dịch. */
  CAMPAIGN_MAX_RECIPIENTS: Joi.number().integer().min(1).default(5000),
  /** SMTP (giống identity). Bỏ trống SMTP_HOST => chỉ ghi nội dung email ra log. */
  SMTP_HOST: Joi.string().allow('').default(''),
  SMTP_PORT: Joi.number().port().default(1025),
  SMTP_SECURE: Joi.string().valid('true', 'false').default('false'),
  SMTP_USER: Joi.string().allow('').default(''),
  SMTP_PASS: Joi.string().allow('').default(''),
  MAIL_FROM: Joi.string().default('Artium <no-reply@artium.local>'),
};
