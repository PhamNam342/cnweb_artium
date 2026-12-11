import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bảng nghiệp vụ CRM (docs/database/schema-entities.md, mục 8):
 * danh bạ + nhóm khách, chiến dịch email, private view.
 * Thêm 2 bảng projection (không có trong doc gốc, giống social/commerce):
 *  - user_summaries: email + tên người dùng (từ identity) để tạo contact khi khách mua / đăng ký sự kiện.
 *  - artwork_summaries: tác phẩm (từ catalog) để chọn vào private view.
 * private_views.link_version: mỗi lần "đổi link" tăng 1 => link cũ hết hiệu lực
 * (token = HMAC(secret, id.version), DB chỉ lưu SHA-256 của token).
 */
export class CrmTables1765000000000 implements MigrationInterface {
  name = 'CrmTables1765000000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `CREATE TYPE "contact_source" AS ENUM ('manual', 'purchase', 'event', 'inquiry', 'import')`,
    );
    await qr.query(
      `CREATE TYPE "contact_status" AS ENUM ('active', 'unsubscribed', 'bounced')`,
    );
    await qr.query(`CREATE TYPE "segment_type" AS ENUM ('static', 'dynamic')`);
    await qr.query(
      `CREATE TYPE "campaign_status" AS ENUM ('draft', 'scheduled', 'sending', 'sent', 'cancelled')`,
    );
    await qr.query(
      `CREATE TYPE "recipient_status" AS ENUM ('pending', 'sent', 'failed', 'bounced')`,
    );
    await qr.query(
      `CREATE TYPE "private_view_status" AS ENUM ('active', 'expired', 'revoked')`,
    );

    await qr.query(`
      CREATE TABLE "user_summaries" (
        "user_id" uuid NOT NULL,
        "email" varchar(320) NOT NULL,
        "full_name" varchar(255) NOT NULL,
        "seller_slug" varchar(80),
        "updated_at" timestamptz NOT NULL,
        CONSTRAINT "PK_crm_user_summaries" PRIMARY KEY ("user_id")
      )`);
    await qr.query(`
      CREATE TABLE "artwork_summaries" (
        "artwork_id" uuid NOT NULL,
        "seller_id" uuid NOT NULL,
        "title" varchar(255) NOT NULL,
        "cover_image_url" varchar(1024),
        "price" bigint,
        "status" varchar(32) NOT NULL,
        "is_public" boolean NOT NULL DEFAULT false,
        "updated_at" timestamptz NOT NULL,
        CONSTRAINT "PK_crm_artwork_summaries" PRIMARY KEY ("artwork_id")
      )`);
    await qr.query(
      `CREATE INDEX "idx_crm_artwork_summaries_seller" ON "artwork_summaries" ("seller_id")`,
    );

    await qr.query(`
      CREATE TABLE "contacts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "seller_id" uuid NOT NULL,
        "user_id" uuid,
        "email" varchar(320) NOT NULL,
        "full_name" varchar(255),
        "phone" varchar(20),
        "source" "contact_source" NOT NULL DEFAULT 'manual',
        "status" "contact_status" NOT NULL DEFAULT 'active',
        "tags" text[] NOT NULL DEFAULT '{}',
        "notes" text,
        "total_orders" int NOT NULL DEFAULT 0,
        "total_spent" bigint NOT NULL DEFAULT 0,
        "last_order_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_contacts" PRIMARY KEY ("id"),
        CONSTRAINT "uq_contacts_seller_email" UNIQUE ("seller_id", "email"),
        CONSTRAINT "chk_contacts_totals" CHECK ("total_orders" >= 0 AND "total_spent" >= 0),
        CONSTRAINT "chk_contacts_email_lower" CHECK ("email" = lower("email"))
      )`);
    await qr.query(
      `CREATE INDEX "idx_contacts_seller_status" ON "contacts" ("seller_id", "status")`,
    );
    await qr.query(
      `CREATE INDEX "idx_contacts_seller_user" ON "contacts" ("seller_id", "user_id")`,
    );

    await qr.query(`
      CREATE TABLE "segments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "seller_id" uuid NOT NULL,
        "name" varchar(255) NOT NULL,
        "type" "segment_type" NOT NULL,
        "rules" jsonb,
        "member_count" int NOT NULL DEFAULT 0,
        "last_computed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_segments" PRIMARY KEY ("id"),
        CONSTRAINT "chk_segments_rules" CHECK (("type" = 'dynamic') = ("rules" IS NOT NULL))
      )`);
    await qr.query(
      `CREATE INDEX "idx_segments_seller" ON "segments" ("seller_id")`,
    );
    await qr.query(`
      CREATE TABLE "segment_members" (
        "segment_id" uuid NOT NULL,
        "contact_id" uuid NOT NULL,
        "added_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_segment_members" PRIMARY KEY ("segment_id", "contact_id"),
        CONSTRAINT "fk_segment_members_segment" FOREIGN KEY ("segment_id") REFERENCES "segments"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_segment_members_contact" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_segment_members_contact" ON "segment_members" ("contact_id")`,
    );

    await qr.query(`
      CREATE TABLE "email_campaigns" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "seller_id" uuid NOT NULL,
        "name" varchar(255) NOT NULL,
        "subject" varchar(255) NOT NULL,
        "body_html" text NOT NULL,
        "status" "campaign_status" NOT NULL DEFAULT 'draft',
        "scheduled_at" timestamptz,
        "sent_at" timestamptz,
        "recipient_count" int NOT NULL DEFAULT 0,
        "opened_count" int NOT NULL DEFAULT 0,
        "clicked_count" int NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_email_campaigns" PRIMARY KEY ("id"),
        CONSTRAINT "chk_email_campaigns_counts" CHECK ("recipient_count" >= 0 AND "opened_count" >= 0 AND "clicked_count" >= 0)
      )`);
    await qr.query(
      `CREATE INDEX "idx_email_campaigns_seller_status" ON "email_campaigns" ("seller_id", "status")`,
    );
    await qr.query(
      `CREATE INDEX "idx_email_campaigns_status_scheduled" ON "email_campaigns" ("status", "scheduled_at")`,
    );
    await qr.query(`
      CREATE TABLE "campaign_segments" (
        "campaign_id" uuid NOT NULL,
        "segment_id" uuid NOT NULL,
        CONSTRAINT "PK_campaign_segments" PRIMARY KEY ("campaign_id", "segment_id"),
        CONSTRAINT "fk_campaign_segments_campaign" FOREIGN KEY ("campaign_id") REFERENCES "email_campaigns"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_campaign_segments_segment" FOREIGN KEY ("segment_id") REFERENCES "segments"("id") ON DELETE CASCADE
      )`);
    await qr.query(`
      CREATE TABLE "campaign_recipients" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "campaign_id" uuid NOT NULL,
        "contact_id" uuid NOT NULL,
        "email" varchar(320) NOT NULL,
        "status" "recipient_status" NOT NULL DEFAULT 'pending',
        "sent_at" timestamptz,
        "opened_at" timestamptz,
        "clicked_at" timestamptz,
        "error" text,
        CONSTRAINT "PK_campaign_recipients" PRIMARY KEY ("id"),
        CONSTRAINT "uq_campaign_recipients" UNIQUE ("campaign_id", "contact_id"),
        CONSTRAINT "fk_campaign_recipients_campaign" FOREIGN KEY ("campaign_id") REFERENCES "email_campaigns"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_campaign_recipients_contact" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_campaign_recipients_campaign_status" ON "campaign_recipients" ("campaign_id", "status")`,
    );

    await qr.query(`
      CREATE TABLE "private_views" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "seller_id" uuid NOT NULL,
        "title" varchar(255) NOT NULL,
        "description" text,
        "access_token_hash" char(64) NOT NULL,
        "link_version" int NOT NULL DEFAULT 1,
        "password_hash" varchar(255),
        "expires_at" timestamptz,
        "max_views" int,
        "view_count" int NOT NULL DEFAULT 0,
        "show_prices" boolean NOT NULL DEFAULT true,
        "allow_purchase" boolean NOT NULL DEFAULT true,
        "status" "private_view_status" NOT NULL DEFAULT 'active',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_private_views" PRIMARY KEY ("id"),
        CONSTRAINT "uq_private_views_token" UNIQUE ("access_token_hash"),
        CONSTRAINT "chk_private_views_limits" CHECK (("max_views" IS NULL OR "max_views" > 0) AND "view_count" >= 0 AND "link_version" > 0)
      )`);
    await qr.query(
      `CREATE INDEX "idx_private_views_seller_status" ON "private_views" ("seller_id", "status")`,
    );
    await qr.query(`
      CREATE TABLE "private_view_artworks" (
        "private_view_id" uuid NOT NULL,
        "artwork_id" uuid NOT NULL,
        "display_order" int NOT NULL DEFAULT 0,
        "note" text,
        CONSTRAINT "PK_private_view_artworks" PRIMARY KEY ("private_view_id", "artwork_id"),
        CONSTRAINT "fk_private_view_artworks_view" FOREIGN KEY ("private_view_id") REFERENCES "private_views"("id") ON DELETE CASCADE
      )`);
    await qr.query(`
      CREATE TABLE "private_view_invitees" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "private_view_id" uuid NOT NULL,
        "contact_id" uuid,
        "email" varchar(320) NOT NULL,
        "invited_at" timestamptz NOT NULL DEFAULT now(),
        "viewed_at" timestamptz,
        CONSTRAINT "PK_private_view_invitees" PRIMARY KEY ("id"),
        CONSTRAINT "uq_private_view_invitees" UNIQUE ("private_view_id", "email"),
        CONSTRAINT "fk_private_view_invitees_view" FOREIGN KEY ("private_view_id") REFERENCES "private_views"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_private_view_invitees_contact" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL
      )`);
  }

  async down(qr: QueryRunner): Promise<void> {
    for (const t of [
      'private_view_invitees',
      'private_view_artworks',
      'private_views',
      'campaign_recipients',
      'campaign_segments',
      'email_campaigns',
      'segment_members',
      'segments',
      'contacts',
      'artwork_summaries',
      'user_summaries',
    ]) {
      await qr.query(`DROP TABLE "${t}"`);
    }
    for (const t of [
      'private_view_status',
      'recipient_status',
      'campaign_status',
      'segment_type',
      'contact_status',
      'contact_source',
    ]) {
      await qr.query(`DROP TYPE "${t}"`);
    }
  }
}
