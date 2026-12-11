import { MigrationInterface, QueryRunner } from 'typeorm';

/** Trang portfolio riêng của nghệ sĩ + đăng ký nhận bản tin (vào danh bạ, nguồn 'website'). */
export class PortfolioSites1765400000200 implements MigrationInterface {
  name = 'PortfolioSites1765400000200';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `ALTER TYPE "contact_source" ADD VALUE IF NOT EXISTS 'website'`,
    );
    await qr.query(
      `ALTER TABLE "user_summaries" ADD "seller_active" boolean NOT NULL DEFAULT true`,
    );
    await qr.query(
      `CREATE TYPE "site_template" AS ENUM ('classic', 'gallery', 'dark')`,
    );
    await qr.query(`
      CREATE TABLE "portfolio_sites" (
        "seller_id" uuid NOT NULL,
        "is_published" boolean NOT NULL DEFAULT false,
        "template" "site_template" NOT NULL DEFAULT 'classic',
        "accent_color" character varying(7) NOT NULL DEFAULT '#0f6bff',
        "headline" character varying(160),
        "about" text,
        "hero_artwork_id" uuid,
        "featured_artwork_ids" uuid array NOT NULL DEFAULT '{}',
        "show_prices" boolean NOT NULL DEFAULT true,
        "newsletter_enabled" boolean NOT NULL DEFAULT true,
        "newsletter_title" character varying(120),
        "contact_email" character varying(320),
        "published_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_portfolio_sites_accent" CHECK ("accent_color" ~ '^#[0-9a-f]{6}$'),
        CONSTRAINT "chk_portfolio_sites_featured" CHECK (cardinality("featured_artwork_ids") <= 12),
        CONSTRAINT "PK_portfolio_sites" PRIMARY KEY ("seller_id")
      )`);
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "portfolio_sites"`);
    await qr.query(`DROP TYPE "site_template"`);
    await qr.query(`ALTER TABLE "user_summaries" DROP COLUMN "seller_active"`);
    // Postgres không xóa được giá trị enum: 'website' ở lại contact_source (vô hại).
  }
}
