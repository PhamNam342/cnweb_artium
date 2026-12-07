import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thanh toán nhiều cổng: thêm cột provider (payos | vnpay | mock), đổi tên mã giao dịch
 * payos_order_code => order_code (VNPay dùng làm vnp_TxnRef) và sequence tương ứng.
 */
export class PaymentProviders1764600000000 implements MigrationInterface {
  name = 'PaymentProviders1764600000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `CREATE TYPE "payment_provider" AS ENUM ('payos', 'vnpay', 'mock')`,
    );
    await qr.query(
      `ALTER SEQUENCE "payos_order_code_seq" RENAME TO "payment_order_code_seq"`,
    );

    await qr.query(
      `ALTER TABLE "payments" RENAME COLUMN "payos_order_code" TO "order_code"`,
    );
    await qr.query(
      `ALTER TABLE "payments" RENAME CONSTRAINT "uq_payments_payos_order_code" TO "uq_payments_order_code"`,
    );
    await qr.query(
      `ALTER TABLE "payments" ADD COLUMN "provider" "payment_provider" NOT NULL DEFAULT 'payos'`,
    );
    // Thanh toán giả lập trước đây: link trỏ về trang /payments/mock/... của web.
    await qr.query(
      `UPDATE "payments" SET "provider" = 'mock' WHERE "checkout_url" LIKE '%/payments/mock/%'`,
    );
    await qr.query(
      `ALTER TABLE "payments" ALTER COLUMN "provider" DROP DEFAULT`,
    );

    await qr.query(
      `ALTER TABLE "payment_webhook_events" RENAME COLUMN "payos_order_code" TO "order_code"`,
    );
    await qr.query(
      `ALTER TABLE "payment_webhook_events" ADD COLUMN "provider" "payment_provider" NOT NULL DEFAULT 'payos'`,
    );
    await qr.query(
      `ALTER TABLE "payment_webhook_events" ALTER COLUMN "provider" DROP DEFAULT`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(
      `ALTER TABLE "payment_webhook_events" DROP COLUMN "provider"`,
    );
    await qr.query(
      `ALTER TABLE "payment_webhook_events" RENAME COLUMN "order_code" TO "payos_order_code"`,
    );
    await qr.query(`ALTER TABLE "payments" DROP COLUMN "provider"`);
    await qr.query(
      `ALTER TABLE "payments" RENAME CONSTRAINT "uq_payments_order_code" TO "uq_payments_payos_order_code"`,
    );
    await qr.query(
      `ALTER TABLE "payments" RENAME COLUMN "order_code" TO "payos_order_code"`,
    );
    await qr.query(
      `ALTER SEQUENCE "payment_order_code_seq" RENAME TO "payos_order_code_seq"`,
    );
    await qr.query(`DROP TYPE "payment_provider"`);
  }
}
