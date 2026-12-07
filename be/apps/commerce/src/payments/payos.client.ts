import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface PaymentLinkRequest {
  orderCode: number;
  amount: number;
  /** ≤ 25 ký tự. */
  description: string;
  returnUrl: string;
  cancelUrl: string;
  /** Unix (giây). */
  expiredAt: number;
  buyerName?: string;
  buyerPhone?: string;
  items?: { name: string; quantity: number; price: number }[];
}

export interface PaymentLink {
  paymentLinkId: string;
  checkoutUrl: string;
  qrCode: string;
}

export interface PaymentLinkInfo {
  status: string; // PENDING | PAID | PROCESSING | CANCELLED | EXPIRED | UNDERPAID | FAILED
  amount: number;
  amountPaid: number;
  transactions: {
    reference: string;
    transactionDateTime: string;
    amount: number;
  }[];
}

/** Dữ liệu trong webhook PayOS (`data`). */
export interface PayOsWebhookData {
  orderCode: number;
  amount: number;
  description: string;
  accountNumber: string;
  reference: string;
  transactionDateTime: string;
  currency: string;
  paymentLinkId: string;
  code: string;
  desc: string;
  [key: string]: string | number | null;
}

export interface PayOsWebhookBody {
  code?: string;
  desc?: string;
  success?: boolean;
  data?: PayOsWebhookData;
  signature?: string;
}

/** Chữ ký khi tạo link thanh toán: đúng 5 trường, theo thứ tự chữ cái. */
export function signPaymentRequest(
  r: Pick<
    PaymentLinkRequest,
    'amount' | 'cancelUrl' | 'description' | 'orderCode' | 'returnUrl'
  >,
  checksumKey: string,
): string {
  const s = `amount=${r.amount}&cancelUrl=${r.cancelUrl}&description=${r.description}&orderCode=${r.orderCode}&returnUrl=${r.returnUrl}`;
  return createHmac('sha256', checksumKey).update(s).digest('hex');
}

/**
 * Chữ ký của object dữ liệu (webhook, phản hồi API): sắp key theo chữ cái, null => '',
 * mảng => JSON (mỗi phần tử cũng sắp key), nối dạng key=value&...; HMAC-SHA256 hex.
 * Giống thư viện chính thức @payos/node.
 */
export function signObject(
  data: Record<string, unknown>,
  checksumKey: string,
): string {
  const sortKeys = (o: Record<string, unknown>) =>
    Object.keys(o)
      .sort()
      .reduce<Record<string, unknown>>((acc, k) => ((acc[k] = o[k]), acc), {});
  const sorted = sortKeys(data);
  const query = Object.keys(sorted)
    .filter((k) => sorted[k] !== undefined)
    .map((k) => {
      let v = sorted[k];
      if (Array.isArray(v)) {
        v = JSON.stringify(
          (v as unknown[]).map((x) =>
            x && typeof x === 'object'
              ? sortKeys(x as Record<string, unknown>)
              : x,
          ),
        );
      }
      if (v === null || v === undefined || v === 'null' || v === 'undefined')
        v = '';
      return `${k}=${String(v)}`;
    })
    .join('&');
  return createHmac('sha256', checksumKey).update(query).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

interface PayOsResponse<T> {
  code: string;
  desc: string;
  data: T | null;
  signature?: string;
}

/**
 * Gọi API PayOS (https://api-merchant.payos.vn). Thiếu khóa => `enabled = false`
 * (commerce chuyển sang thanh toán giả lập nếu được phép).
 */
@Injectable()
export class PayOsClient {
  private readonly logger = new Logger(PayOsClient.name);
  private readonly clientId: string;
  private readonly apiKey: string;
  private readonly checksumKey: string;
  private readonly baseUrl: string;

  constructor(config: ConfigService) {
    this.clientId = config.get<string>('PAYOS_CLIENT_ID', '');
    this.apiKey = config.get<string>('PAYOS_API_KEY', '');
    this.checksumKey = config.get<string>('PAYOS_CHECKSUM_KEY', '');
    this.baseUrl = config.get<string>(
      'PAYOS_BASE_URL',
      'https://api-merchant.payos.vn',
    );
  }

  get enabled(): boolean {
    return Boolean(this.clientId && this.apiKey && this.checksumKey);
  }

  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: object,
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': this.clientId,
          'x-api-key': this.apiKey,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new BadGatewayException(
        `Không kết nối được PayOS: ${(e as Error).message}`,
      );
    }
    const json = (await res
      .json()
      .catch(() => null)) as PayOsResponse<T> | null;
    if (!json || json.code !== '00' || !json.data) {
      throw new BadGatewayException(
        `PayOS từ chối: ${json?.desc ?? res.statusText}`,
      );
    }
    if (
      json.signature &&
      !safeEqual(signObject(json.data, this.checksumKey), json.signature)
    ) {
      throw new BadGatewayException('Phản hồi PayOS sai chữ ký');
    }
    return json.data;
  }

  async createPaymentLink(r: PaymentLinkRequest): Promise<PaymentLink> {
    const data = await this.call<PaymentLink>('POST', '/v2/payment-requests', {
      ...r,
      signature: signPaymentRequest(r, this.checksumKey),
    });
    return {
      paymentLinkId: data.paymentLinkId,
      checkoutUrl: data.checkoutUrl,
      qrCode: data.qrCode,
    };
  }

  getPaymentLink(orderCode: number): Promise<PaymentLinkInfo> {
    return this.call<PaymentLinkInfo>(
      'GET',
      `/v2/payment-requests/${orderCode}`,
    );
  }

  async cancelPaymentLink(orderCode: number, reason: string): Promise<void> {
    try {
      await this.call('POST', `/v2/payment-requests/${orderCode}/cancel`, {
        cancellationReason: reason,
      });
    } catch (e) {
      this.logger.warn(
        `Không hủy được link PayOS ${orderCode}: ${(e as Error).message}`,
      );
    }
  }

  /** Kiểm chữ ký webhook; sai => 400. Trả về `data`. */
  verifyWebhook(body: PayOsWebhookBody): PayOsWebhookData {
    if (!this.checksumKey) throw new BadRequestException('Chưa cấu hình PayOS');
    const { data, signature } = body;
    if (
      !data ||
      typeof data !== 'object' ||
      typeof signature !== 'string' ||
      !signature
    ) {
      throw new BadRequestException('Webhook không hợp lệ');
    }
    if (
      !Number.isSafeInteger(data.orderCode) ||
      !Number.isSafeInteger(data.amount)
    ) {
      throw new BadRequestException('Webhook không hợp lệ');
    }
    if (!safeEqual(signObject(data, this.checksumKey), signature)) {
      throw new BadRequestException('Sai chữ ký webhook');
    }
    return data;
  }
}
