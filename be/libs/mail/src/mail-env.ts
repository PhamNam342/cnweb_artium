import * as Joi from 'joi';

/** Biến môi trường gửi mail (giống identity). Không có SMTP_HOST => chỉ ghi log. */
export const mailEnvSchema: Joi.PartialSchemaMap = {
  SMTP_HOST: Joi.string().allow('').default(''),
  SMTP_PORT: Joi.number().port().default(1025),
  SMTP_SECURE: Joi.string().valid('true', 'false').default('false'),
  SMTP_USER: Joi.string().allow('').default(''),
  SMTP_PASS: Joi.string().allow('').default(''),
  MAIL_FROM: Joi.string().default('Artium <no-reply@artium.local>'),
};
