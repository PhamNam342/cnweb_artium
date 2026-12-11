import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Trang quản trị:
 * - users: thời điểm + lý do khóa tài khoản.
 * - seller_profiles: thời điểm gửi yêu cầu xác minh (xếp hàng duyệt) + ghi chú khi từ chối.
 * - admin_audit_logs: nhật ký thao tác của quản trị viên (khóa / mở khóa, đổi vai trò, duyệt xác minh).
 */
export class AdminConsole1765300000000 implements MigrationInterface {
  name = 'AdminConsole1765300000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`ALTER TABLE "users" ADD "suspended_at" timestamptz`);
    await qr.query(`ALTER TABLE "users" ADD "suspension_reason" varchar(500)`);
    await qr.query(
      `ALTER TABLE "seller_profiles" ADD "verification_requested_at" timestamptz`,
    );
    await qr.query(
      `ALTER TABLE "seller_profiles" ADD "verification_note" varchar(500)`,
    );
    await qr.query(
      `UPDATE "seller_profiles" SET "verification_requested_at" = "updated_at" WHERE "verification_status" = 'pending'`,
    );
    await qr.query(`
      CREATE TABLE "admin_audit_logs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "admin_id" uuid NOT NULL,
        "action" varchar(50) NOT NULL,
        "target_type" varchar(30) NOT NULL,
        "target_id" uuid NOT NULL,
        "summary" varchar(500) NOT NULL,
        "meta" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_admin_audit_logs" PRIMARY KEY ("id")
      )`);
    await qr.query(
      `CREATE INDEX "idx_admin_audit_target" ON "admin_audit_logs" ("target_type", "target_id", "created_at")`,
    );
    await qr.query(
      `CREATE INDEX "idx_admin_audit_created" ON "admin_audit_logs" ("created_at")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "admin_audit_logs"`);
    await qr.query(
      `ALTER TABLE "seller_profiles" DROP COLUMN "verification_note"`,
    );
    await qr.query(
      `ALTER TABLE "seller_profiles" DROP COLUMN "verification_requested_at"`,
    );
    await qr.query(`ALTER TABLE "users" DROP COLUMN "suspension_reason"`);
    await qr.query(`ALTER TABLE "users" DROP COLUMN "suspended_at"`);
  }
}
