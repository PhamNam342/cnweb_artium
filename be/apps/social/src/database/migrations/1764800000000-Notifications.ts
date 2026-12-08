import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thông báo in-app (notifications):
 * - Cột theo docs/database/schema-entities.md + 3 cột nullable (actor_id, target_type, target_id).
 * - Index đọc danh sách + đếm chưa đọc.
 * - Unique partial index chống trùng cho tym (social.reaction.created) và theo dõi (social.followed).
 */
export class Notifications1764800000000 implements MigrationInterface {
  name = 'Notifications1764800000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      CREATE TABLE "notifications" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "actor_id" uuid,
        "type" varchar(64) NOT NULL,
        "target_type" varchar(32),
        "target_id" uuid,
        "title" varchar(255) NOT NULL,
        "body" text,
        "data" jsonb NOT NULL DEFAULT '{}',
        "read_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notifications" PRIMARY KEY ("id")
      )`);
    await qr.query(
      `CREATE INDEX "idx_notifications_user_created" ON "notifications" ("user_id", "created_at" DESC)`,
    );
    await qr.query(
      `CREATE INDEX "idx_notifications_user_unread" ON "notifications" ("user_id") WHERE "read_at" IS NULL`,
    );
    await qr.query(
      `CREATE UNIQUE INDEX "uq_notifications_dedup" ON "notifications" ("user_id", "type", "actor_id", "target_type", "target_id") WHERE "type" IN ('social.reaction.created', 'social.followed')`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "notifications"`);
  }
}
