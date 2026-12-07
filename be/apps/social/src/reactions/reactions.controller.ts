import type { AuthUser } from '@app/common';
import { CurrentUser, Public } from '@app/common';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ReactionState, ReactionStatusDto } from './dto/reaction.dto';
import { ReactionsService } from './reactions.service';

/** Like ("tym"): /api/reactions/:targetType/:targetId (targetType: artwork | moment | comment). */
@ApiTags('reactions')
@ApiBearerAuth()
@Controller('reactions')
export class ReactionsController {
  constructor(private readonly reactions: ReactionsService) {}

  /** Số like của nhiều đối tượng một lần (thẻ ở trang Khám phá, feed moments). */
  @Public()
  @Post('status')
  @HttpCode(200)
  status(
    @Body() dto: ReactionStatusDto,
    @CurrentUser() user?: AuthUser,
  ): Promise<Record<string, ReactionState>> {
    return this.reactions.status(dto.targetType, dto.ids, user);
  }

  @Public()
  @Get(':targetType/:targetId')
  get(
    @Param('targetType') type: string,
    @Param('targetId', ParseUUIDPipe) id: string,
    @CurrentUser() user?: AuthUser,
  ): Promise<ReactionState> {
    return this.reactions.get(type, id, user);
  }

  @Put(':targetType/:targetId')
  like(
    @CurrentUser() user: AuthUser,
    @Param('targetType') type: string,
    @Param('targetId', ParseUUIDPipe) id: string,
  ): Promise<ReactionState> {
    return this.reactions.like(user, type, id);
  }

  @Delete(':targetType/:targetId')
  unlike(
    @CurrentUser() user: AuthUser,
    @Param('targetType') type: string,
    @Param('targetId', ParseUUIDPipe) id: string,
  ): Promise<ReactionState> {
    return this.reactions.unlike(user, type, id);
  }
}
