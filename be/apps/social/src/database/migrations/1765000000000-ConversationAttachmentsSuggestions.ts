import { MigrationInterface, QueryRunner } from 'typeorm';

/** Ghi nhận đơn mua trên social để chat gợi ý lại tác phẩm liên quan. */
export class ConversationAttachmentsSuggestions1765000000000 implements MigrationInterface {
  name = 'ConversationAttachmentsSuggestions1765000000000';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      CREATE TABLE "conversation_purchase_summaries" (
        "order_id" uuid NOT NULL,
        "artwork_id" uuid NOT NULL,
        "buyer_id" uuid NOT NULL,
        "seller_id" uuid NOT NULL,
        "purchased_at" timestamptz NOT NULL,
        CONSTRAINT "PK_60a608e152c154118f8732883c0" PRIMARY KEY ("order_id", "artwork_id")
      )
    `);
    await qr.query(
      `CREATE INDEX "idx_conversation_purchases_buyer_seller_date" ON "conversation_purchase_summaries" ("buyer_id", "seller_id", "purchased_at")`,
    );
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP TABLE "conversation_purchase_summaries"`);
  }
}
