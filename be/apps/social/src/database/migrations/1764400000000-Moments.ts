import { MigrationInterface, QueryRunner } from 'typeorm';

/** Moments (issue 04): bài đăng ảnh / video ngắn + tác phẩm gắn kèm. */
export class Moments1764400000000 implements MigrationInterface {
  name = 'Moments1764400000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `CREATE TYPE "moment_media_type" AS ENUM ('image', 'video')`,
    );
    await qr.query(`
      CREATE TABLE "moments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "caption" varchar(500),
        "media_url" varchar(1024) NOT NULL,
        "media_public_id" varchar(255) NOT NULL,
        "media_type" "moment_media_type" NOT NULL,
        "thumbnail_url" varchar(1024) NOT NULL,
        "duration_sec" numeric(5,2),
        "expires_at" timestamptz NOT NULL,
        "is_archived" boolean NOT NULL DEFAULT false,
        "view_count" integer NOT NULL DEFAULT 0,
        "reaction_count" integer NOT NULL DEFAULT 0,
        "comment_count" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_moments" PRIMARY KEY ("id")
      )`);
    await qr.query(
      `CREATE INDEX "idx_moments_user_created" ON "moments" ("user_id", "created_at")`,
    );
    await qr.query(
      `CREATE INDEX "idx_moments_active" ON "moments" ("expires_at") WHERE NOT "is_archived"`,
    );
    await qr.query(`
      CREATE TABLE "moment_artworks" (
        "moment_id" uuid NOT NULL,
        "artwork_id" uuid NOT NULL,
        "display_order" smallint NOT NULL,
        CONSTRAINT "PK_moment_artworks" PRIMARY KEY ("moment_id", "artwork_id"),
        CONSTRAINT "fk_moment_artworks_moment" FOREIGN KEY ("moment_id") REFERENCES "moments"("id") ON DELETE CASCADE
      )`);
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "moment_artworks"`);
    await qr.query(`DROP TABLE "moments"`);
    await qr.query(`DROP TYPE "moment_media_type"`);
  }
}
