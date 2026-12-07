import { PageQueryDto } from '@app/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';

/** Bình luận không bình luận vào bình luận: trả lời dùng parentId. */
export const COMMENTABLE_TYPES = ['artwork', 'moment'] as const;
export type CommentableType = (typeof COMMENTABLE_TYPES)[number];

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CommentContentDto {
  @ApiProperty({ minLength: 1, maxLength: 1000, description: 'Văn bản thuần' })
  @Transform(trim)
  @IsString()
  @Length(1, 1000, { message: 'Bình luận dài từ 1 đến 1000 ký tự' })
  content!: string;
}

export class CreateCommentDto extends CommentContentDto {
  @ApiProperty({ enum: COMMENTABLE_TYPES })
  @IsIn(COMMENTABLE_TYPES)
  targetType!: CommentableType;

  @ApiProperty()
  @IsUUID()
  targetId!: string;

  @ApiPropertyOptional({
    description:
      'Trả lời một bình luận (gốc hoặc câu trả lời, BE tự gắn về câu gốc)',
  })
  @IsOptional()
  @IsUUID()
  parentId?: string;
}

export class UpdateCommentDto extends CommentContentDto {}

export class ListCommentsQueryDto extends PageQueryDto {
  @ApiProperty({ enum: COMMENTABLE_TYPES })
  @IsIn(COMMENTABLE_TYPES)
  targetType!: CommentableType;

  @ApiProperty()
  @IsUUID()
  targetId!: string;
}

export interface CommentAuthor {
  id: string | null;
  fullName: string;
  avatarUrl: string | null;
  sellerSlug: string | null;
}

export interface CommentView {
  id: string;
  author: CommentAuthor;
  /** null khi đã xóa */
  content: string | null;
  parentId: string | null;
  replyCount: number;
  likeCount: number;
  likedByMe: boolean;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  canEdit: boolean;
  canDelete: boolean;
}
