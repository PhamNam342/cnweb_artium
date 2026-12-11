import { mailEnvSchema } from '@app/mail';
import { storageEnvSchema } from '@app/storage';
import * as Joi from 'joi';

export const socialEnvSchema: Joi.PartialSchemaMap = {
  /** CLOUDINARY_* — moments dùng để cấp vé upload và xóa file. */
  ...storageEnvSchema,
  /** SMTP_* + MAIL_FROM: email mời vào sự kiện / báo hủy sự kiện. */
  ...mailEnvSchema,
  /** Địa chỉ web — link RSVP và "Xem thêm sự kiện" trong email. */
  WEB_ORIGIN: Joi.string().uri().default('http://localhost:5173'),
  /** Bật/tắt consumer nhận event từ service khác (tắt khi chạy test). */
  EVENT_CONSUMERS_ENABLED: Joi.string().valid('true', 'false').default('true'),
  /** Moment hiển thị trong feed bao lâu (giờ). */
  MOMENT_TTL_HOURS: Joi.number().integer().min(1).max(720).default(24),
  /** Mỗi người đăng tối đa bao nhiêu moment trong 24 giờ. */
  MOMENT_DAILY_LIMIT: Joi.number().integer().min(1).default(20),
};
