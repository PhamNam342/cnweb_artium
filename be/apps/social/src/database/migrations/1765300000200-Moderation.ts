import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Kiểm duyệt cộng đồng:
 * - reports: người dùng báo cáo tác phẩm / sự kiện / bình luận / tài khoản vi phạm.
 * - events: quản trị viên ẩn sự kiện vi phạm.
 * - comments.moderated_at: bình luận bị quản trị viên gỡ (vẫn là xóa mềm qua deleted_at).
 * - user_summaries.is_active: tài khoản bị khóa => ẩn sự kiện họ tổ chức.
 */
export class Moderation1765300000200 implements MigrationInterface {
  name = 'Moderation1765300000200';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `CREATE TYPE "report_target_type" AS ENUM ('artwork', 'event', 'comment', 'user')`,
    );
    await qr.query(
      `CREATE TYPE "report_reason" AS ENUM ('spam', 'inappropriate', 'copyright', 'scam', 'harassment', 'other')`,
    );
    await qr.query(
      `CREATE TYPE "report_status" AS ENUM ('open', 'resolved', 'dismissed')`,
    );
    await qr.query(`
      CREATE TABLE "reports" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "reporter_id" uuid NOT NULL,
        "target_type" "report_target_type" NOT NULL,
        "target_id" uuid NOT NULL,
        "target_owner_id" uuid,
        "reason" "report_reason" NOT NULL,
        "note" varchar(1000),
        "status" "report_status" NOT NULL DEFAULT 'open',
        "resolution" varchar(30),
        "resolution_note" varchar(500),
        "resolved_by" uuid,
        "resolved_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_reports" PRIMARY KEY ("id")
      )`);
    await qr.query(
      `CREATE UNIQUE INDEX "uq_reports_open_per_reporter" ON "reports" ("reporter_id", "target_type", "target_id") WHERE "status" = 'open'`,
    );
    await qr.query(
      `CREATE INDEX "idx_reports_status_created" ON "reports" ("status", "created_at")`,
    );
    await qr.query(
      `CREATE INDEX "idx_reports_target" ON "reports" ("target_type", "target_id")`,
    );
    await qr.query(
      `ALTER TABLE "events" ADD "moderation_hidden_at" timestamptz`,
    );
    await qr.query(`ALTER TABLE "events" ADD "moderation_reason" varchar(500)`);
    await qr.query(`ALTER TABLE "comments" ADD "moderated_at" timestamptz`);
    await qr.query(
      `ALTER TABLE "user_summaries" ADD "is_active" boolean NOT NULL DEFAULT true`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`ALTER TABLE "user_summaries" DROP COLUMN "is_active"`);
    await qr.query(`ALTER TABLE "comments" DROP COLUMN "moderated_at"`);
    await qr.query(`ALTER TABLE "events" DROP COLUMN "moderation_reason"`);
    await qr.query(`ALTER TABLE "events" DROP COLUMN "moderation_hidden_at"`);
    await qr.query(`DROP TABLE "reports"`);
    await qr.query(`DROP TYPE "report_status"`);
    await qr.query(`DROP TYPE "report_reason"`);
    await qr.query(`DROP TYPE "report_target_type"`);
  }
}
