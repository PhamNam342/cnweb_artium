import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Kiểm duyệt:
 * - artworks: quản trị viên ẩn tác phẩm vi phạm (người bán vẫn thấy, không đăng lại được).
 * - seller_summaries.is_active: tài khoản nghệ sĩ bị khóa => ẩn mọi tác phẩm công khai.
 */
export class Moderation1765300000100 implements MigrationInterface {
  name = 'Moderation1765300000100';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `ALTER TABLE "artworks" ADD "moderation_hidden_at" timestamptz`,
    );
    await qr.query(
      `ALTER TABLE "artworks" ADD "moderation_reason" varchar(500)`,
    );
    await qr.query(`ALTER TABLE "artworks" ADD "moderated_by" uuid`);
    await qr.query(
      `CREATE INDEX "idx_artworks_moderation_hidden" ON "artworks" ("moderation_hidden_at") WHERE "moderation_hidden_at" IS NOT NULL`,
    );
    await qr.query(
      `ALTER TABLE "seller_summaries" ADD "is_active" boolean NOT NULL DEFAULT true`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`ALTER TABLE "seller_summaries" DROP COLUMN "is_active"`);
    await qr.query(`DROP INDEX "idx_artworks_moderation_hidden"`);
    await qr.query(`ALTER TABLE "artworks" DROP COLUMN "moderated_by"`);
    await qr.query(`ALTER TABLE "artworks" DROP COLUMN "moderation_reason"`);
    await qr.query(`ALTER TABLE "artworks" DROP COLUMN "moderation_hidden_at"`);
  }
}
