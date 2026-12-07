import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Theo dõi người dùng (issue 03): bảng follows với khóa chính (follower_id, followee_id)
 * và ràng buộc không tự theo dõi chính mình.
 */
export class Follows1764500000000 implements MigrationInterface {
  name = 'Follows1764500000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      CREATE TABLE "follows" (
        "follower_id" uuid NOT NULL,
        "followee_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_follows" PRIMARY KEY ("follower_id", "followee_id"),
        CONSTRAINT "chk_follows_not_self" CHECK ("follower_id" <> "followee_id")
      )`);
    await qr.query(
      `CREATE INDEX "idx_follows_followee" ON "follows" ("followee_id", "created_at" DESC)`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "follows"`);
  }
}
