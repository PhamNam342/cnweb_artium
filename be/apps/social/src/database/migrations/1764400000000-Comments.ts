import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bình luận (issue 02): một bảng cho mọi đối tượng (artwork, moment...), trả lời 1 cấp qua parent_id.
 * Xóa mềm bằng deleted_at; content giữ nguyên trong DB để kiểm tra lại, chỉ API trả về null.
 */
export class Comments1764400000000 implements MigrationInterface {
  name = 'Comments1764400000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      CREATE TABLE "comments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "target_type" "social_target_type" NOT NULL,
        "target_id" uuid NOT NULL,
        "target_owner_id" uuid NOT NULL,
        "parent_id" uuid,
        "content" text NOT NULL,
        "reaction_count" integer NOT NULL DEFAULT 0,
        "reply_count" integer NOT NULL DEFAULT 0,
        "edited_at" timestamptz,
        "deleted_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_comments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_comments_parent" FOREIGN KEY ("parent_id") REFERENCES "comments" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_comments_content" CHECK (char_length("content") BETWEEN 1 AND 1000)
      )`);
    await qr.query(
      `CREATE INDEX "idx_comments_target" ON "comments" ("target_type", "target_id", "created_at")`,
    );
    await qr.query(
      `CREATE INDEX "idx_comments_parent" ON "comments" ("parent_id")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "comments"`);
  }
}
