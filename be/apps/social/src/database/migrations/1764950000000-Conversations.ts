import { MigrationInterface, QueryRunner } from 'typeorm';

/** Chat 1-1; giữ đủ enum và cột cho các loại hội thoại/tin nhắn tương lai. */
export class Conversations1764950000000 implements MigrationInterface {
  name = 'Conversations1764950000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `CREATE TYPE "conversation_type" AS ENUM ('direct', 'group', 'inquiry')`,
    );
    await qr.query(
      `CREATE TYPE "participant_role" AS ENUM ('member', 'admin')`,
    );
    await qr.query(
      `CREATE TYPE "message_type" AS ENUM ('text', 'image', 'file', 'artwork_share', 'system')`,
    );
    await qr.query(`ALTER TABLE "artwork_summaries" ADD COLUMN "price" bigint`);

    await qr.query(`
      CREATE TABLE "conversations" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "type" "conversation_type" NOT NULL,
        "title" varchar(255),
        "direct_key" varchar(80),
        "context_type" varchar(32),
        "context_id" uuid,
        "created_by" uuid NOT NULL,
        "last_message_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ee34f4f7ced4ec8681f26bf04ef" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_f148dd40b152409d973f6563f96" UNIQUE ("direct_key")
      )`);
    await qr.query(
      `CREATE INDEX "idx_conversations_last_message_at" ON "conversations" ("last_message_at")`,
    );

    await qr.query(`
      CREATE TABLE "conversation_participants" (
        "conversation_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "role" "participant_role" NOT NULL DEFAULT 'member',
        "last_read_message_id" uuid,
        "last_read_at" timestamptz,
        "muted_until" timestamptz,
        "joined_at" timestamptz NOT NULL DEFAULT now(),
        "left_at" timestamptz,
        CONSTRAINT "PK_fdcd6405d74e797f10fa8360338" PRIMARY KEY ("conversation_id", "user_id"),
        CONSTRAINT "fk_conversation_participants_conversation" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE
      )`);
    await qr.query(
      `CREATE INDEX "idx_conversation_participants_user" ON "conversation_participants" ("user_id")`,
    );

    await qr.query(`
      CREATE TABLE "messages" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "conversation_id" uuid NOT NULL,
        "sender_id" uuid NOT NULL,
        "type" "message_type" NOT NULL DEFAULT 'text',
        "content" text,
        "attachments" jsonb NOT NULL DEFAULT '[]',
        "reply_to_id" uuid,
        "edited_at" timestamptz,
        "deleted_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_18325f38ae6de43878487eff986" PRIMARY KEY ("id"),
        CONSTRAINT "fk_messages_conversation" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_messages_reply_to" FOREIGN KEY ("reply_to_id") REFERENCES "messages"("id") ON DELETE SET NULL,
        CONSTRAINT "chk_messages_text_content_length" CHECK ("type" <> 'text' OR ("content" IS NOT NULL AND char_length("content") BETWEEN 1 AND 2000))
      )`);
    await qr.query(
      `CREATE INDEX "idx_messages_conversation_created" ON "messages" ("conversation_id", "created_at")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "messages"`);
    await qr.query(`DROP TABLE "conversation_participants"`);
    await qr.query(`DROP TABLE "conversations"`);
    await qr.query(`ALTER TABLE "artwork_summaries" DROP COLUMN "price"`);
    await qr.query(`DROP TYPE "message_type"`);
    await qr.query(`DROP TYPE "participant_role"`);
    await qr.query(`DROP TYPE "conversation_type"`);
  }
}
