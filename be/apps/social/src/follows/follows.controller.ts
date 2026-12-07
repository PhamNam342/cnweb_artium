import { CurrentUser, PageQueryDto, Public } from '@app/common';
import type { AuthUser } from '@app/common';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { FollowThrottlerGuard } from './follow-throttler.guard';
import { FollowsService } from './follows.service';

/** Tối đa 30 lượt theo dõi / bỏ theo dõi mỗi phút cho mỗi người dùng. */
const FOLLOW_LIMIT = { default: { limit: 30, ttl: 60_000 } };

@ApiTags('follows')
@Controller('follows')
export class FollowsController {
  constructor(private readonly follows: FollowsService) {}

  @ApiBearerAuth()
  @UseGuards(FollowThrottlerGuard)
  @Throttle(FOLLOW_LIMIT)
  @HttpCode(200)
  @Post(':userId')
  follow(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.follows.follow(user, userId);
  }

  @ApiBearerAuth()
  @UseGuards(FollowThrottlerGuard)
  @Throttle(FOLLOW_LIMIT)
  @HttpCode(200)
  @Delete(':userId')
  unfollow(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.follows.unfollow(user, userId);
  }

  @Public()
  @Get(':userId/stats')
  stats(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.follows.stats(userId, user);
  }

  @Public()
  @Get(':userId/followers')
  followers(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() q: PageQueryDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.follows.followers(userId, q, user);
  }

  @Public()
  @Get(':userId/following')
  following(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() q: PageQueryDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.follows.following(userId, q, user);
  }
}
