import { MigrationInterface, QueryRunner } from 'typeorm';

/** Lượt xem tác phẩm theo ngày (trang Summary của nghệ sĩ). */
export class ArtworkViews1765400000100 implements MigrationInterface {
  name = 'ArtworkViews1765400000100';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      CREATE TABLE "artwork_view_days" (
        "artwork_id" uuid NOT NULL,
        "day" date NOT NULL,
        "seller_id" uuid NOT NULL,
        "views" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_artwork_view_days" PRIMARY KEY ("artwork_id", "day"),
        CONSTRAINT "fk_artwork_view_days_artwork" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_artwork_view_days_seller_day" ON "artwork_view_days" ("seller_id", "day")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "artwork_view_days"`);
  }
}
