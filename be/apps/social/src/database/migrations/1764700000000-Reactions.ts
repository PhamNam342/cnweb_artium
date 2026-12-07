import { MigrationInterface, QueryRunner } from 'typeorm';

/** Like ("tym") cho tác phẩm, moment, bình luận (issue 01): mỗi người 1 like / 1 đối tượng. */
export class Reactions1764700000000 implements MigrationInterface {
  name = 'Reactions1764700000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      CREATE TABLE "reactions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "target_type" "social_target_type" NOT NULL,
        "target_id" uuid NOT NULL,
        "target_owner_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_reactions" PRIMARY KEY ("id"),
        CONSTRAINT "uq_reactions_user_target" UNIQUE ("user_id", "target_type", "target_id")
      )`);
    await qr.query(
      `CREATE INDEX "idx_reactions_target" ON "reactions" ("target_type", "target_id")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "reactions"`);
  }
}
