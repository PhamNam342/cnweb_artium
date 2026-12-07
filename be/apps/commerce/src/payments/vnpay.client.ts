import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Tham số VNPay gửi về (return URL / IPN), đã giải mã URL. */
export type VnpayParams = Record<string, string>;

export interface VnpayPaymentRequest {
  /** vnp_TxnRef — duy nhất cho mỗi lần thanh toán. */
  txnRef: string;
  /** VND (chưa nhân 100). */
  amount: number;
  /** Không dấu, không ký tự đặc biệt. */
  orderInfo: string;
  returnUrl: string;
  createdAt: Date;
  expiresAt: Date;
  ipAddr?: string;
  locale?: 'vn' | 'en';
}

/** Kết quả đã kiểm chữ ký. */
export interface VnpayResult {
  txnRef: string;
  /** VND (đã chia 100). */
  amount: number;
  success: boolean;
  responseCode: string;
  transactionStatus: string;
  transactionNo: string | null;
  bankCode: string | null;
  payDate: Date | null;
  message: string;
}

/** Ý nghĩa vnp_ResponseCode (tài liệu VNPay). */
const RESPONSE_MESSAGES: Record<string, string> = {
  '00': 'Giao dịch thành công',
  '07': 'Trừ tiền thành công nhưng giao dịch bị nghi ngờ',
  '09': 'Thẻ/Tài khoản chưa đăng ký Internet Banking',
  '10': 'Xác thực thông tin thẻ/tài khoản sai quá 3 lần',
  '11': 'Đã hết hạn chờ thanh toán',
  '12': 'Thẻ/Tài khoản bị khóa',
  '13': 'Nhập sai mật khẩu xác thực giao dịch (OTP)',
  '24': 'Người mua hủy thanh toán',
  '51': 'Tài khoản không đủ số dư',
  '65': 'Tài khoản vượt quá hạn mức giao dịch trong ngày',
  '75': 'Ngân hàng thanh toán đang bảo trì',
  '79': 'Nhập sai mật khẩu thanh toán quá số lần quy định',
  '99': 'Lỗi không xác định',
};

export function vnpayMessage(code: string): string {
  return RESPONSE_MESSAGES[code] ?? `Thanh toán không thành công (mã ${code})`;
}

/**
 * Chuỗi ký của VNPay: sắp key tăng dần, mỗi giá trị encodeURIComponent (khoảng trắng => '+'),
 * nối key=value&...; giống code mẫu chính thức của VNPay cho Node.js.
 */
export function vnpaySignData(params: VnpayParams): string {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map(
      (k) =>
        `${encodeURIComponent(k)}=${encodeURIComponent(params[k]).replace(/%20/g, '+')}`,
    )
    .join('&');
}

export function vnpaySign(params: VnpayParams, hashSecret: string): string {
  return createHmac('sha512', hashSecret)
    .update(Buffer.from(vnpaySignData(params), 'utf-8'))
    .digest('hex');
}

/** yyyyMMddHHmmss theo giờ Việt Nam (GMT+7) — định dạng VNPay yêu cầu. */
export function vnpayDate(d: Date): string {
  const t = new Date(d.getTime() + 7 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}${p(t.getUTCHours())}${p(t.getUTCMinutes())}${p(t.getUTCSeconds())}`;
}

export function parseVnpayDate(s: string | undefined): Date | null {
  const m = s?.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Cổng VNPay (https://sandbox.vnpayment.vn). Thiếu VNPAY_TMN_CODE / VNPAY_HASH_SECRET => `enabled = false`.
 * VNPay không có API tạo link: ta tự dựng URL thanh toán có chữ ký HMAC-SHA512.
 */
@Injectable()
export class VnpayClient {
  private readonly tmnCode: string;
  private readonly hashSecret: string;
  private readonly paymentUrl: string;

  constructor(config: ConfigService) {
    this.tmnCode = config.get<string>('VNPAY_TMN_CODE', '');
    this.hashSecret = config.get<string>('VNPAY_HASH_SECRET', '');
    this.paymentUrl = config.get<string>(
      'VNPAY_PAYMENT_URL',
      'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
    );
  }

  get enabled(): boolean {
    return Boolean(this.tmnCode && this.hashSecret);
  }

  buildPaymentUrl(r: VnpayPaymentRequest): string {
    const params: VnpayParams = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: this.tmnCode,
      vnp_Amount: String(Math.round(r.amount) * 100),
      vnp_CurrCode: 'VND',
      vnp_TxnRef: r.txnRef,
      vnp_OrderInfo: r.orderInfo,
      vnp_OrderType: 'other',
      vnp_Locale: r.locale ?? 'vn',
      vnp_ReturnUrl: r.returnUrl,
      vnp_IpAddr: r.ipAddr ?? '127.0.0.1',
      vnp_CreateDate: vnpayDate(r.createdAt),
      vnp_ExpireDate: vnpayDate(r.expiresAt),
    };
    const hash = vnpaySign(params, this.hashSecret);
    return `${this.paymentUrl}?${vnpaySignData(params)}&vnp_SecureHash=${hash}`;
  }

  /** Kiểm chữ ký tham số VNPay gửi về; sai => null. */
  verify(query: Record<string, unknown>): VnpayResult | null {
    const params: VnpayParams = {};
    for (const [k, v] of Object.entries(query)) {
      if (k.startsWith('vnp_') && typeof v === 'string') params[k] = v;
    }
    const given = params.vnp_SecureHash?.toLowerCase();
    delete params.vnp_SecureHash;
    delete params.vnp_SecureHashType;
    if (!given || !this.enabled || !params.vnp_TxnRef) return null;
    const expected = vnpaySign(params, this.hashSecret);
    if (
      given.length !== expected.length ||
      !timingSafeEqual(Buffer.from(given), Buffer.from(expected))
    ) {
      return null;
    }
    if (params.vnp_TmnCode !== this.tmnCode) return null;
    const responseCode = params.vnp_ResponseCode ?? '';
    const transactionStatus = params.vnp_TransactionStatus ?? '';
    const success = responseCode === '00' && transactionStatus === '00';
    return {
      txnRef: params.vnp_TxnRef,
      amount: Math.floor(Number(params.vnp_Amount ?? 0) / 100),
      success,
      responseCode,
      transactionStatus,
      transactionNo: params.vnp_TransactionNo || null,
      bankCode: params.vnp_BankCode || null,
      payDate: parseVnpayDate(params.vnp_PayDate),
      message: success
        ? vnpayMessage('00')
        : vnpayMessage(responseCode || transactionStatus || '99'),
    };
  }
}
