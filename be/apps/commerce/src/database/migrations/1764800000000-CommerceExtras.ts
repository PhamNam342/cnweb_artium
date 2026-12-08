import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hoàn thiện commerce: mã giảm giá, hoàn tiền, chi trả cho nghệ sĩ, hóa đơn bán nhanh.
 * Bổ sung so với tài liệu schema ban đầu:
 * - refunds: requested_by, refund_account (tài khoản nhận tiền hoàn), rejection_reason
 * - payout_items: thêm invoice_id (chi trả cả tiền hóa đơn), seller_order_id thành NULL được,
 *   đúng 1 trong 2 có giá trị
 */
export class CommerceExtras1764800000000 implements MigrationInterface {
  name = 'CommerceExtras1764800000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`CREATE TYPE "discount_type" AS ENUM ('percent', 'fixed')`);
    await qr.query(
      `CREATE TYPE "refund_status" AS ENUM ('pending', 'completed', 'rejected')`,
    );
    await qr.query(
      `CREATE TYPE "payout_status" AS ENUM ('pending', 'processing', 'paid', 'failed')`,
    );
    await qr.query(
      `CREATE TYPE "invoice_status" AS ENUM ('draft', 'sent', 'paid', 'cancelled')`,
    );
    await qr.query(`CREATE SEQUENCE "invoice_number_seq" START 1`);

    // ---- Mã giảm giá ----
    await qr.query(`
      CREATE TABLE "promotions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "seller_id" uuid,
        "code" varchar(32) NOT NULL,
        "description" varchar(255),
        "discount_type" "discount_type" NOT NULL,
        "discount_value" bigint NOT NULL,
        "min_order_amount" bigint NOT NULL DEFAULT 0,
        "max_discount_amount" bigint,
        "starts_at" timestamptz NOT NULL,
        "ends_at" timestamptz,
        "max_uses" integer,
        "max_uses_per_user" integer NOT NULL DEFAULT 1,
        "used_count" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_promotions" PRIMARY KEY ("id"),
        CONSTRAINT "uq_promotions_code" UNIQUE ("code"),
        CONSTRAINT "chk_promotions_value" CHECK ("discount_value" > 0 AND ("discount_type" <> 'percent' OR "discount_value" <= 100)),
        CONSTRAINT "chk_promotions_uses" CHECK ("used_count" >= 0 AND "max_uses_per_user" >= 1)
      )`);
    await qr.query(
      `CREATE INDEX "idx_promotions_seller_active" ON "promotions" ("seller_id", "is_active")`,
    );
    await qr.query(`
      CREATE TABLE "promotion_redemptions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "promotion_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "discount_amount" bigint NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_promotion_redemptions" PRIMARY KEY ("id"),
        CONSTRAINT "uq_promotion_redemptions_promotion_order" UNIQUE ("promotion_id", "order_id"),
        CONSTRAINT "fk_promotion_redemptions_promotion" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_promotion_redemptions_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_promotion_redemptions_promotion_user" ON "promotion_redemptions" ("promotion_id", "user_id")`,
    );

    // ---- Hóa đơn ----
    await qr.query(`
      CREATE TABLE "invoices" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "invoice_number" varchar(20) NOT NULL,
        "seller_id" uuid NOT NULL,
        "buyer_id" uuid,
        "customer_name" varchar(255) NOT NULL,
        "customer_email" varchar(320) NOT NULL,
        "status" "invoice_status" NOT NULL DEFAULT 'draft',
        "subtotal_amount" bigint NOT NULL,
        "discount_amount" bigint NOT NULL DEFAULT 0,
        "total_amount" bigint NOT NULL,
        "note" text,
        "due_at" timestamptz,
        "sent_at" timestamptz,
        "paid_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_invoices" PRIMARY KEY ("id"),
        CONSTRAINT "uq_invoices_invoice_number" UNIQUE ("invoice_number"),
        CONSTRAINT "chk_invoices_amounts" CHECK ("discount_amount" >= 0 AND "total_amount" >= 0 AND "discount_amount" <= "subtotal_amount")
      )`);
    await qr.query(
      `CREATE INDEX "idx_invoices_seller_status" ON "invoices" ("seller_id", "status")`,
    );
    await qr.query(
      `CREATE INDEX "idx_invoices_buyer" ON "invoices" ("buyer_id")`,
    );
    await qr.query(`
      CREATE TABLE "invoice_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "invoice_id" uuid NOT NULL,
        "artwork_id" uuid,
        "description" varchar(500) NOT NULL,
        "unit_price" bigint NOT NULL,
        "quantity" integer NOT NULL DEFAULT 1,
        "line_total" bigint NOT NULL,
        CONSTRAINT "PK_invoice_items" PRIMARY KEY ("id"),
        CONSTRAINT "chk_invoice_items_amounts" CHECK ("unit_price" >= 0 AND "quantity" > 0),
        CONSTRAINT "fk_invoice_items_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_invoice_items_invoice" ON "invoice_items" ("invoice_id")`,
    );
    await qr.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "fk_payments_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT`,
    );

    // ---- Hoàn tiền ----
    await qr.query(`
      CREATE TABLE "refunds" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payment_id" uuid NOT NULL,
        "amount" bigint NOT NULL,
        "reason" varchar(255) NOT NULL,
        "status" "refund_status" NOT NULL DEFAULT 'pending',
        "requested_by" uuid,
        "refund_account" jsonb,
        "bank_transfer_ref" varchar(64),
        "rejection_reason" varchar(255),
        "processed_by" uuid,
        "processed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_refunds" PRIMARY KEY ("id"),
        CONSTRAINT "chk_refunds_amount" CHECK ("amount" > 0),
        CONSTRAINT "fk_refunds_payment" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT
      )`);
    await qr.query(
      `CREATE INDEX "idx_refunds_payment" ON "refunds" ("payment_id")`,
    );

    // ---- Chi trả cho nghệ sĩ ----
    await qr.query(`
      CREATE TABLE "seller_payout_accounts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "seller_id" uuid NOT NULL,
        "bank_bin" varchar(10) NOT NULL,
        "bank_name" varchar(255) NOT NULL,
        "account_number" varchar(32) NOT NULL,
        "account_name" varchar(255) NOT NULL,
        "is_verified" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_seller_payout_accounts" PRIMARY KEY ("id"),
        CONSTRAINT "uq_seller_payout_accounts_seller" UNIQUE ("seller_id")
      )`);
    await qr.query(`
      CREATE TABLE "payouts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "seller_id" uuid NOT NULL,
        "payout_account_id" uuid NOT NULL,
        "amount" bigint NOT NULL,
        "status" "payout_status" NOT NULL DEFAULT 'pending',
        "transfer_reference" varchar(64),
        "failure_reason" varchar(255),
        "paid_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payouts" PRIMARY KEY ("id"),
        CONSTRAINT "chk_payouts_amount" CHECK ("amount" > 0),
        CONSTRAINT "fk_payouts_account" FOREIGN KEY ("payout_account_id") REFERENCES "seller_payout_accounts"("id") ON DELETE RESTRICT
      )`);
    await qr.query(
      `CREATE INDEX "idx_payouts_seller_status" ON "payouts" ("seller_id", "status")`,
    );
    await qr.query(`
      CREATE TABLE "payout_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payout_id" uuid NOT NULL,
        "seller_order_id" uuid,
        "invoice_id" uuid,
        "amount" bigint NOT NULL,
        CONSTRAINT "PK_payout_items" PRIMARY KEY ("id"),
        CONSTRAINT "uq_payout_items_seller_order" UNIQUE ("seller_order_id"),
        CONSTRAINT "uq_payout_items_invoice" UNIQUE ("invoice_id"),
        CONSTRAINT "chk_payout_items_one_source" CHECK (("seller_order_id" IS NULL) <> ("invoice_id" IS NULL)),
        CONSTRAINT "fk_payout_items_payout" FOREIGN KEY ("payout_id") REFERENCES "payouts"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_payout_items_seller_order" FOREIGN KEY ("seller_order_id") REFERENCES "seller_orders"("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_payout_items_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT
      )`);
    await qr.query(
      `CREATE INDEX "idx_payout_items_payout" ON "payout_items" ("payout_id")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(
      `ALTER TABLE "payments" DROP CONSTRAINT "fk_payments_invoice"`,
    );
    for (const t of [
      'payout_items',
      'payouts',
      'seller_payout_accounts',
      'refunds',
      'invoice_items',
      'invoices',
      'promotion_redemptions',
      'promotions',
    ]) {
      await qr.query(`DROP TABLE "${t}"`);
    }
    await qr.query(`DROP SEQUENCE "invoice_number_seq"`);
    for (const e of [
      'invoice_status',
      'payout_status',
      'refund_status',
      'discount_type',
    ]) {
      await qr.query(`DROP TYPE "${e}"`);
    }
  }
}
