import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mời vào sự kiện (Figma "Invite to Event Modal", "Guest list / invited"):
 * - event_invites: mỗi email được mời 1 dòng / sự kiện, phản hồi RSVP + trạng thái gửi mail, token (lưu hash).
 * - user_summaries.email: để biết người được mời đã có tài khoản Artium chưa ("On Artium?").
 */
export class EventInvites1765200000000 implements MigrationInterface {
  name = 'EventInvites1765200000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`ALTER TABLE "user_summaries" ADD "email" varchar(320)`);
    await qr.query(
      `CREATE INDEX "idx_user_summaries_email" ON "user_summaries" ("email")`,
    );
    await qr.query(
      `CREATE TYPE "invite_rsvp" AS ENUM ('pending', 'going', 'maybe', 'not_going')`,
    );
    await qr.query(
      `CREATE TYPE "invite_delivery" AS ENUM ('pending', 'sent', 'failed')`,
    );
    await qr.query(`
      CREATE TABLE "event_invites" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "event_id" uuid NOT NULL,
        "email" varchar(320) NOT NULL,
        "name" varchar(255),
        "user_id" uuid,
        "token_hash" char(64) NOT NULL,
        "rsvp" "invite_rsvp" NOT NULL DEFAULT 'pending',
        "responded_at" timestamptz,
        "delivery" "invite_delivery" NOT NULL DEFAULT 'pending',
        "delivery_error" varchar(500),
        "invited_at" timestamptz NOT NULL DEFAULT now(),
        "last_sent_at" timestamptz,
        CONSTRAINT "PK_event_invites" PRIMARY KEY ("id"),
        CONSTRAINT "uq_event_invites_email" UNIQUE ("event_id", "email"),
        CONSTRAINT "uq_event_invites_token" UNIQUE ("token_hash"),
        CONSTRAINT "chk_event_invites_email_lower" CHECK ("email" = lower("email")),
        CONSTRAINT "fk_event_invites_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_event_invites_event_rsvp" ON "event_invites" ("event_id", "rsvp")`,
    );
    await qr.query(
      `CREATE INDEX "idx_event_invites_user" ON "event_invites" ("user_id")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "event_invites"`);
    await qr.query(`DROP TYPE "invite_delivery"`);
    await qr.query(`DROP TYPE "invite_rsvp"`);
    await qr.query(`DROP INDEX "idx_user_summaries_email"`);
    await qr.query(`ALTER TABLE "user_summaries" DROP COLUMN "email"`);
  }
}
