import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum ConversationType {
  Direct = 'direct',
  Group = 'group',
  Inquiry = 'inquiry',
}

export enum ParticipantRole {
  Member = 'member',
  Admin = 'admin',
}

export enum MessageType {
  Text = 'text',
  Image = 'image',
  File = 'file',
  ArtworkShare = 'artwork_share',
  System = 'system',
}

@Entity('conversations')
@Index('idx_conversations_last_message_at', ['lastMessageAt'])
export class Conversation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'enum',
    enum: ConversationType,
    enumName: 'conversation_type',
  })
  type!: ConversationType;

  @Column({ type: 'varchar', length: 255, nullable: true })
  title!: string | null;

  @Column({
    name: 'direct_key',
    type: 'varchar',
    length: 80,
    nullable: true,
    unique: true,
  })
  directKey!: string | null;

  @Column({ name: 'context_type', type: 'varchar', length: 32, nullable: true })
  contextType!: string | null;

  @Column({ name: 'context_id', type: 'uuid', nullable: true })
  contextId!: string | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy!: string;

  @Column({ name: 'last_message_at', type: 'timestamptz', nullable: true })
  lastMessageAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('conversation_participants')
@Index('idx_conversation_participants_user', ['userId'])
export class ConversationParticipant {
  @PrimaryColumn({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;

  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({
    type: 'enum',
    enum: ParticipantRole,
    enumName: 'participant_role',
    default: ParticipantRole.Member,
  })
  role!: ParticipantRole;

  @Column({ name: 'last_read_message_id', type: 'uuid', nullable: true })
  lastReadMessageId!: string | null;

  @Column({ name: 'last_read_at', type: 'timestamptz', nullable: true })
  lastReadAt!: Date | null;

  @Column({ name: 'muted_until', type: 'timestamptz', nullable: true })
  mutedUntil!: Date | null;

  @CreateDateColumn({ name: 'joined_at', type: 'timestamptz' })
  joinedAt!: Date;

  @Column({ name: 'left_at', type: 'timestamptz', nullable: true })
  leftAt!: Date | null;

  @ManyToOne(() => Conversation, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'conversation_id',
    referencedColumnName: 'id',
    foreignKeyConstraintName: 'fk_conversation_participants_conversation',
  })
  conversation?: Conversation;
}

@Entity('messages')
@Index('idx_messages_conversation_created', ['conversationId', 'createdAt'])
@Check(
  'chk_messages_text_content_length',
  '"type" <> \'text\' OR ("content" IS NOT NULL AND char_length("content") BETWEEN 1 AND 2000)',
)
export class Message {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;

  @Column({ name: 'sender_id', type: 'uuid' })
  senderId!: string;

  @Column({
    type: 'enum',
    enum: MessageType,
    enumName: 'message_type',
    default: MessageType.Text,
  })
  type!: MessageType;

  @Column({ type: 'text', nullable: true })
  content!: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  attachments!: Record<string, unknown> | unknown[];

  @Column({ name: 'reply_to_id', type: 'uuid', nullable: true })
  replyToId!: string | null;

  @Column({ name: 'edited_at', type: 'timestamptz', nullable: true })
  editedAt!: Date | null;

  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => Conversation, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'conversation_id',
    referencedColumnName: 'id',
    foreignKeyConstraintName: 'fk_messages_conversation',
  })
  conversation?: Conversation;

  @ManyToOne(() => Message, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'reply_to_id',
    referencedColumnName: 'id',
    foreignKeyConstraintName: 'fk_messages_reply_to',
  })
  replyTo?: Message | null;
}
