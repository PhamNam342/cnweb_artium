import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sự kiện (triển lãm, workshop…): events, event_registrations, event_artworks.
 * Cột theo docs/database/schema-entities.md, mục "events".
 * - registered_count = tổng guest_count của các đăng ký đang 'registered' (giữ chỗ).
 * - Hết chỗ => đăng ký vào 'waitlisted'; có người hủy => đôn theo thứ tự đăng ký.
 */
export class Events1764900000000 implements MigrationInterface {
  name = 'Events1764900000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `CREATE TYPE "event_type" AS ENUM ('exhibition', 'opening', 'workshop', 'talk', 'online')`,
    );
    await qr.query(
      `CREATE TYPE "event_status" AS ENUM ('draft', 'published', 'cancelled', 'completed')`,
    );
    await qr.query(
      `CREATE TYPE "event_visibility" AS ENUM ('public', 'invite_only')`,
    );
    await qr.query(
      `CREATE TYPE "registration_source" AS ENUM ('online', 'invite', 'walk_in')`,
    );
    await qr.query(
      `CREATE TYPE "registration_status" AS ENUM ('registered', 'waitlisted', 'cancelled')`,
    );

    await qr.query(`
      CREATE TABLE "events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizer_id" uuid NOT NULL,
        "title" varchar(255) NOT NULL,
        "description" text,
        "type" "event_type" NOT NULL,
        "status" "event_status" NOT NULL DEFAULT 'draft',
        "visibility" "event_visibility" NOT NULL DEFAULT 'public',
        "starts_at" timestamptz NOT NULL,
        "ends_at" timestamptz NOT NULL,
        "timezone" varchar(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
        "location" jsonb NOT NULL,
        "cover_image_url" varchar(1024),
        "capacity" int,
        "registration_deadline" timestamptz,
        "registered_count" int NOT NULL DEFAULT 0,
        "published_at" timestamptz,
        "cancelled_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_events" PRIMARY KEY ("id"),
        CONSTRAINT "chk_events_time" CHECK ("ends_at" > "starts_at"),
        CONSTRAINT "chk_events_capacity" CHECK ("capacity" IS NULL OR "capacity" > 0),
        CONSTRAINT "chk_events_registered" CHECK ("registered_count" >= 0 AND ("capacity" IS NULL OR "registered_count" <= "capacity")),
        CONSTRAINT "chk_events_deadline" CHECK ("registration_deadline" IS NULL OR "registration_deadline" <= "ends_at")
      )`);
    await qr.query(
      `CREATE INDEX "idx_events_organizer_status" ON "events" ("organizer_id", "status")`,
    );
    await qr.query(
      `CREATE INDEX "idx_events_status_starts" ON "events" ("status", "starts_at")`,
    );

    await qr.query(`
      CREATE TABLE "event_registrations" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "event_id" uuid NOT NULL,
        "user_id" uuid,
        "guest_name" varchar(255),
        "guest_email" varchar(320),
        "guest_count" smallint NOT NULL DEFAULT 1,
        "source" "registration_source" NOT NULL DEFAULT 'online',
        "status" "registration_status" NOT NULL DEFAULT 'registered',
        "checked_in_at" timestamptz,
        "checked_in_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_event_registrations" PRIMARY KEY ("id"),
        CONSTRAINT "uq_event_registrations_user" UNIQUE ("event_id", "user_id"),
        CONSTRAINT "uq_event_registrations_guest_email" UNIQUE ("event_id", "guest_email"),
        CONSTRAINT "chk_event_registrations_who" CHECK ("user_id" IS NOT NULL OR "guest_email" IS NOT NULL),
        CONSTRAINT "chk_event_registrations_guests" CHECK ("guest_count" BETWEEN 1 AND 10),
        CONSTRAINT "fk_event_registrations_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_event_registrations_event_status" ON "event_registrations" ("event_id", "status")`,
    );
    await qr.query(
      `CREATE INDEX "idx_event_registrations_user" ON "event_registrations" ("user_id")`,
    );

    await qr.query(`
      CREATE TABLE "event_artworks" (
        "event_id" uuid NOT NULL,
        "artwork_id" uuid NOT NULL,
        "display_order" int NOT NULL DEFAULT 0,
        "is_featured" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_event_artworks" PRIMARY KEY ("event_id", "artwork_id"),
        CONSTRAINT "fk_event_artworks_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE
      )`);
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "event_artworks"`);
    await qr.query(`DROP TABLE "event_registrations"`);
    await qr.query(`DROP TABLE "events"`);
    await qr.query(`DROP TYPE "registration_status"`);
    await qr.query(`DROP TYPE "registration_source"`);
    await qr.query(`DROP TYPE "event_visibility"`);
    await qr.query(`DROP TYPE "event_status"`);
    await qr.query(`DROP TYPE "event_type"`);
  }
}
