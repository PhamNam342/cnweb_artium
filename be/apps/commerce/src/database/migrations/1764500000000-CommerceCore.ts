import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Commerce lõi: projection từ catalog / identity, giỏ hàng, đơn hàng, thanh toán PayOS.
 * Mã giảm giá, hóa đơn, hoàn tiền, chi trả: migration sau.
 */
export class CommerceCore1764500000000 implements MigrationInterface {
  name = 'CommerceCore1764500000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `CREATE TYPE "order_status" AS ENUM ('pending_payment', 'paid', 'completed', 'cancelled', 'refunded')`,
    );
    await qr.query(
      `CREATE TYPE "seller_order_status" AS ENUM ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')`,
    );
    await qr.query(
      `CREATE TYPE "payment_status" AS ENUM ('pending', 'paid', 'cancelled', 'expired', 'failed')`,
    );
    await qr.query(
      `CREATE TYPE "webhook_status" AS ENUM ('received', 'processed', 'ignored', 'failed')`,
    );
    await qr.query(`CREATE SEQUENCE "order_number_seq" START 1`);
    await qr.query(`CREATE SEQUENCE "payos_order_code_seq" START 100001`);

    // ---- Projection ----
    await qr.query(`
      CREATE TABLE "artwork_summaries" (
        "artwork_id" uuid NOT NULL,
        "seller_id" uuid NOT NULL,
        "title" varchar(100) NOT NULL,
        "cover_image_url" varchar(1024),
        "listing_type" varchar(20) NOT NULL,
        "status" varchar(20) NOT NULL,
        "price" bigint,
        "quantity_available" integer NOT NULL,
        "updated_at" timestamptz NOT NULL,
        CONSTRAINT "PK_commerce_artwork_summaries" PRIMARY KEY ("artwork_id")
      )`);
    await qr.query(`
      CREATE TABLE "seller_summaries" (
        "seller_id" uuid NOT NULL,
        "display_name" varchar(255) NOT NULL,
        "slug" varchar(120),
        "avatar_url" varchar(1024),
        "updated_at" timestamptz NOT NULL,
        CONSTRAINT "PK_commerce_seller_summaries" PRIMARY KEY ("seller_id")
      )`);

    // ---- Giỏ hàng ----
    await qr.query(`
      CREATE TABLE "carts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_carts" PRIMARY KEY ("id"),
        CONSTRAINT "uq_carts_user" UNIQUE ("user_id")
      )`);
    await qr.query(`
      CREATE TABLE "cart_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "cart_id" uuid NOT NULL,
        "artwork_id" uuid NOT NULL,
        "seller_id" uuid NOT NULL,
        "quantity" integer NOT NULL DEFAULT 1,
        "added_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cart_items" PRIMARY KEY ("id"),
        CONSTRAINT "uq_cart_items_cart_artwork" UNIQUE ("cart_id", "artwork_id"),
        CONSTRAINT "chk_cart_items_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "fk_cart_items_cart" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE
      )`);

    // ---- Đơn hàng ----
    await qr.query(`
      CREATE TABLE "orders" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "order_number" varchar(20) NOT NULL,
        "buyer_id" uuid NOT NULL,
        "status" "order_status" NOT NULL DEFAULT 'pending_payment',
        "subtotal_amount" bigint NOT NULL,
        "discount_amount" bigint NOT NULL DEFAULT 0,
        "shipping_amount" bigint NOT NULL DEFAULT 0,
        "total_amount" bigint NOT NULL,
        "promotion_code" varchar(32),
        "shipping_address" jsonb NOT NULL,
        "buyer_note" text,
        "payment_expires_at" timestamptz NOT NULL,
        "paid_at" timestamptz,
        "cancelled_at" timestamptz,
        "cancel_reason" varchar(255),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_orders" PRIMARY KEY ("id"),
        CONSTRAINT "uq_orders_order_number" UNIQUE ("order_number"),
        CONSTRAINT "chk_orders_amounts" CHECK ("subtotal_amount" >= 0 AND "total_amount" >= 0)
      )`);
    await qr.query(
      `CREATE INDEX "idx_orders_buyer_created" ON "orders" ("buyer_id", "created_at")`,
    );
    await qr.query(
      `CREATE INDEX "idx_orders_status_expires" ON "orders" ("status", "payment_expires_at")`,
    );
    await qr.query(`
      CREATE TABLE "seller_orders" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "order_id" uuid NOT NULL,
        "seller_id" uuid NOT NULL,
        "status" "seller_order_status" NOT NULL DEFAULT 'pending',
        "subtotal_amount" bigint NOT NULL,
        "shipping_amount" bigint NOT NULL DEFAULT 0,
        "platform_fee_amount" bigint NOT NULL DEFAULT 0,
        "seller_net_amount" bigint NOT NULL,
        "carrier" varchar(64),
        "tracking_number" varchar(64),
        "shipped_at" timestamptz,
        "delivered_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_seller_orders" PRIMARY KEY ("id"),
        CONSTRAINT "uq_seller_orders_order_seller" UNIQUE ("order_id", "seller_id"),
        CONSTRAINT "fk_seller_orders_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_seller_orders_seller_status_created" ON "seller_orders" ("seller_id", "status", "created_at")`,
    );
    await qr.query(`
      CREATE TABLE "order_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "order_id" uuid NOT NULL,
        "seller_order_id" uuid NOT NULL,
        "artwork_id" uuid NOT NULL,
        "artwork_title" varchar(255) NOT NULL,
        "artwork_image_url" varchar(1024),
        "unit_price" bigint NOT NULL,
        "quantity" integer NOT NULL,
        "line_total" bigint NOT NULL,
        CONSTRAINT "PK_order_items" PRIMARY KEY ("id"),
        CONSTRAINT "fk_order_items_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_order_items_seller_order" FOREIGN KEY ("seller_order_id") REFERENCES "seller_orders"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_order_items_order" ON "order_items" ("order_id")`,
    );
    await qr.query(
      `CREATE INDEX "idx_order_items_seller_order" ON "order_items" ("seller_order_id")`,
    );
    await qr.query(
      `CREATE INDEX "idx_order_items_artwork" ON "order_items" ("artwork_id")`,
    );

    // ---- Thanh toán ----
    await qr.query(`
      CREATE TABLE "payments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "order_id" uuid,
        "invoice_id" uuid,
        "payos_order_code" bigint NOT NULL,
        "payos_payment_link_id" varchar(64),
        "checkout_url" varchar(1024),
        "qr_code" text,
        "amount" bigint NOT NULL,
        "description" varchar(25) NOT NULL,
        "status" "payment_status" NOT NULL DEFAULT 'pending',
        "transaction_reference" varchar(64),
        "paid_at" timestamptz,
        "expires_at" timestamptz NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payments" PRIMARY KEY ("id"),
        CONSTRAINT "uq_payments_payos_order_code" UNIQUE ("payos_order_code"),
        CONSTRAINT "uq_payments_payos_payment_link_id" UNIQUE ("payos_payment_link_id"),
        CONSTRAINT "chk_payments_one_target" CHECK (("order_id" IS NULL) <> ("invoice_id" IS NULL)),
        CONSTRAINT "fk_payments_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT
      )`);
    await qr.query(
      `CREATE INDEX "idx_payments_order" ON "payments" ("order_id")`,
    );
    await qr.query(
      `CREATE INDEX "idx_payments_invoice" ON "payments" ("invoice_id")`,
    );
    await qr.query(
      `CREATE INDEX "idx_payments_status_expires" ON "payments" ("status", "expires_at")`,
    );
    await qr.query(`
      CREATE TABLE "payment_webhook_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payos_order_code" bigint NOT NULL,
        "payload_hash" char(64) NOT NULL,
        "payload" jsonb NOT NULL,
        "status" "webhook_status" NOT NULL DEFAULT 'received',
        "error" text,
        "received_at" timestamptz NOT NULL DEFAULT now(),
        "processed_at" timestamptz,
        CONSTRAINT "PK_payment_webhook_events" PRIMARY KEY ("id"),
        CONSTRAINT "uq_payment_webhook_events_payload_hash" UNIQUE ("payload_hash")
      )`);
    await qr.query(
      `CREATE INDEX "idx_payment_webhook_events_order_code" ON "payment_webhook_events" ("payos_order_code")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    for (const t of [
      'payment_webhook_events',
      'payments',
      'order_items',
      'seller_orders',
      'orders',
      'cart_items',
      'carts',
      'seller_summaries',
      'artwork_summaries',
    ]) {
      await qr.query(`DROP TABLE "${t}"`);
    }
    await qr.query(`DROP SEQUENCE "payos_order_code_seq"`);
    await qr.query(`DROP SEQUENCE "order_number_seq"`);
    for (const e of [
      'webhook_status',
      'payment_status',
      'seller_order_status',
      'order_status',
    ]) {
      await qr.query(`DROP TYPE "${e}"`);
    }
  }
}
