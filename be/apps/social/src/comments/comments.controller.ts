import { CurrentUser, PageQueryDto, Public } from '@app/common';
import type { AuthUser } from '@app/common';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CommentsService } from './comments.service';
import { CommentThrottlerGuard } from './comment-throttler.guard';
import {
  CreateCommentDto,
  ListCommentsQueryDto,
  UpdateCommentDto,
} from './dto/comment.dto';

/** Tối đa 10 bình luận / phút cho mỗi người dùng. */
const POST_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('comments')
@Controller('comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Public()
  @Get()
  list(@Query() q: ListCommentsQueryDto, @CurrentUser() user?: AuthUser) {
    return this.comments.list(q, user);
  }

  @Public()
  @Get(':id/replies')
  replies(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: PageQueryDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.comments.replies(id, q, user);
  }

  @ApiBearerAuth()
  @UseGuards(CommentThrottlerGuard)
  @Throttle(POST_LIMIT)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCommentDto) {
    return this.comments.create(user, dto);
  }

  @ApiBearerAuth()
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCommentDto,
  ) {
    return this.comments.update(user, id, dto.content);
  }

  @ApiBearerAuth()
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.comments.remove(user, id);
  }
}
