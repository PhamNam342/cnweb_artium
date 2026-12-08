import * as Joi from 'joi';

export const commerceEnvSchema: Joi.PartialSchemaMap = {
  EVENT_CONSUMERS_ENABLED: Joi.string().valid('true', 'false').default('true'),
  /** Địa chỉ web, để PayOS / VNPay chuyển người mua về sau khi thanh toán / hủy. */
  WEB_ORIGIN: Joi.string().default('http://localhost:5173'),
  /** Khóa PayOS (my.payos.vn → Kênh thanh toán). Thiếu 1 trong 3 => chế độ thanh toán giả lập. */
  PAYOS_CLIENT_ID: Joi.string().allow('').default(''),
  PAYOS_API_KEY: Joi.string().allow('').default(''),
  PAYOS_CHECKSUM_KEY: Joi.string().allow('').default(''),
  PAYOS_BASE_URL: Joi.string().default('https://api-merchant.payos.vn'),
  /** Khóa VNPay (sandbox: đăng ký tại sandbox.vnpayment.vn/devreg, nhận qua email). */
  VNPAY_TMN_CODE: Joi.string().allow('').default(''),
  VNPAY_HASH_SECRET: Joi.string().allow('').default(''),
  VNPAY_PAYMENT_URL: Joi.string().default(
    'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
  ),
  /** Cổng thanh toán: auto (PayOS nếu đủ khóa, rồi VNPay, rồi giả lập) | payos | vnpay | mock. */
  PAYMENT_PROVIDER: Joi.string()
    .valid('auto', 'payos', 'vnpay', 'mock')
    .default('auto'),
  /**
   * Cho phép thanh toán giả lập (nút "Đã thanh toán", không có tiền thật). Mặc định TẮT;
   * chỉ bật khi dev. NODE_ENV=production thì bắt buộc false (bật => service không khởi động).
   */
  PAYMENT_MOCK_ENABLED: Joi.string()
    .valid('true', 'false')
    .default('false')
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.invalid('true').messages({
        'any.only':
          'PAYMENT_MOCK_ENABLED=true bị cấm khi NODE_ENV=production (thanh toán giả lập)',
      }),
    }),
  /** Số ngày sau khi giao hàng thành công mới được rút tiền (phòng khi phải hoàn tiền). */
  PAYOUT_HOLD_DAYS: Joi.number().integer().min(0).max(60).default(3),
  /** Số tiền tối thiểu (VND) cho một lần yêu cầu rút. */
  PAYOUT_MIN_AMOUNT: Joi.number().integer().min(0).default(50000),
  /** Thời gian giữ hàng / hạn thanh toán (phút). */
  ORDER_PAYMENT_TTL_MINUTES: Joi.number()
    .integer()
    .min(2)
    .max(1440)
    .default(15),
  /** Phí sàn (%) trừ vào tiền nghệ sĩ nhận. */
  PLATFORM_FEE_PERCENT: Joi.number().min(0).max(50).default(10),
};
