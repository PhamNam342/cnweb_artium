import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { ArtworkSummary } from '../summaries/artwork-summary.entity';
import { UserSummary } from '../summaries/user-summary.entity';
import { MomentArtwork } from './entities/moment-artwork.entity';
import { Moment, MomentMediaType } from './entities/moment.entity';

export interface UserSummaryResponse {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  sellerSlug: string | null;
}

export interface MomentResponse {
  id: string;
  author: UserSummaryResponse;
  caption: string | null;
  mediaType: MomentMediaType;
  mediaUrl: string;
  thumbnailUrl: string;
  durationSec: number | null;
  artworks: { id: string; title: string; coverImageUrl: string | null }[];
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  /** Chỉ chủ moment thấy số thật; người khác nhận 0. */
  viewCount: number;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  canDelete: boolean;
}

export const UNKNOWN_USER_NAME = 'Người dùng Artium';

/**
 * Đổi Moment (entity) thành JSON trả về. Luôn map CẢ DANH SÁCH một lần:
 * 1 query user_summaries + 1 query moment_artworks + 1 query artwork_summaries, không N+1.
 * Issue 05 dùng lại (feed, xem một moment) và điền likedByMe.
 */
@Injectable()
export class MomentMapper {
  async toResponses(
    m: EntityManager,
    moments: Moment[],
    viewerId?: string,
    likedIds: Set<string> = new Set(),
  ): Promise<MomentResponse[]> {
    if (moments.length === 0) return [];
    const ids = moments.map((x) => x.id);
    const userIds = [...new Set(moments.map((x) => x.userId))];

    const [users, links] = await Promise.all([
      m.find(UserSummary, { where: { userId: In(userIds) } }),
      m.find(MomentArtwork, {
        where: { momentId: In(ids) },
        order: { displayOrder: 'ASC' },
      }),
    ]);
    const artworkIds = [...new Set(links.map((l) => l.artworkId))];
    const artworks = artworkIds.length
      ? await m.find(ArtworkSummary, {
          where: { artworkId: In(artworkIds), isPublic: true },
        })
      : [];

    const userById = new Map(users.map((u) => [u.userId, u]));
    const artworkById = new Map(artworks.map((a) => [a.artworkId, a]));
    const now = Date.now();

    return moments.map((x) => {
      const u = userById.get(x.userId);
      const isOwner = viewerId === x.userId;
      return {
        id: x.id,
        author: {
          id: x.userId,
          fullName: u?.fullName ?? UNKNOWN_USER_NAME,
          avatarUrl: u?.avatarUrl ?? null,
          sellerSlug: u?.sellerSlug ?? null,
        },
        caption: x.caption,
        mediaType: x.mediaType,
        mediaUrl: x.mediaUrl,
        thumbnailUrl: x.thumbnailUrl,
        durationSec: x.durationSec === null ? null : Number(x.durationSec),
        artworks: links
          .filter((l) => l.momentId === x.id)
          .map((l) => artworkById.get(l.artworkId))
          .filter((a): a is ArtworkSummary => Boolean(a))
          .map((a) => ({
            id: a.artworkId,
            title: a.title,
            coverImageUrl: a.coverImageUrl,
          })),
        createdAt: x.createdAt.toISOString(),
        expiresAt: x.expiresAt.toISOString(),
        expired: x.isArchived || x.expiresAt.getTime() <= now,
        viewCount: isOwner ? x.viewCount : 0,
        likeCount: x.reactionCount,
        commentCount: x.commentCount,
        likedByMe: likedIds.has(x.id),
        canDelete: isOwner,
      };
    });
  }
}
