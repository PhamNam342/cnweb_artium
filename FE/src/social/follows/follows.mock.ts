import type { Page, UserSummary } from '../types';
import type { FollowActionResult, FollowStats } from './types';

/**
 * Dữ liệu giả cho tính năng theo dõi, bật bằng VITE_SOCIAL_MOCK=true.
 */
const delay = () => new Promise((r) => setTimeout(r, 100));

const MOCK_USERS: UserSummary[] = [
  {
    id: '00000000-0000-4000-a000-000000000011',
    fullName: 'Nguyễn Thị Lan',
    avatarUrl: null,
    sellerSlug: 'nguyen-thi-lan',
  },
  {
    id: '00000000-0000-4000-a000-000000000012',
    fullName: 'Trần Đức Minh',
    avatarUrl: null,
    sellerSlug: 'tran-duc-minh',
  },
  {
    id: '00000000-0000-4000-a000-000000000002',
    fullName: 'Lê Hoàng Anh',
    avatarUrl: null,
    sellerSlug: null,
  },
];

const followedByViewer = new Set<string>(['00000000-0000-4000-a000-000000000011']);
const extraFollowers = new Map<string, number>();

function followerCountOf(userId: string): number {
  const base = MOCK_USERS.filter((u) => u.id !== userId).length;
  return Math.max(0, base + (extraFollowers.get(userId) ?? 0));
}

function paginate<T>(items: T[], page = 1, pageSize = 20): Page<T> {
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
  };
}

export const followsMock = {
  async follow(userId: string): Promise<FollowActionResult> {
    await delay();
    if (!followedByViewer.has(userId)) {
      followedByViewer.add(userId);
      extraFollowers.set(userId, (extraFollowers.get(userId) ?? 0) + 1);
    }
    return { following: true, followerCount: followerCountOf(userId) };
  },

  async unfollow(userId: string): Promise<FollowActionResult> {
    await delay();
    if (followedByViewer.has(userId)) {
      followedByViewer.delete(userId);
      extraFollowers.set(userId, (extraFollowers.get(userId) ?? 0) - 1);
    }
    return { following: false, followerCount: followerCountOf(userId) };
  },

  async stats(userId: string): Promise<FollowStats> {
    await delay();
    return {
      followerCount: followerCountOf(userId),
      followingCount: followedByViewer.size,
      isFollowing: followedByViewer.has(userId),
    };
  },

  async followers(
    userId: string,
    q: { page?: number; pageSize?: number } = {},
  ): Promise<Page<UserSummary>> {
    await delay();
    const list = MOCK_USERS.filter((u) => u.id !== userId).map((u) => ({
      ...u,
      isFollowing: followedByViewer.has(u.id),
    }));
    return paginate(list, q.page, q.pageSize);
  },

  async following(
    userId: string,
    q: { page?: number; pageSize?: number } = {},
  ): Promise<Page<UserSummary>> {
    await delay();
    const list = MOCK_USERS.filter((u) => u.id !== userId && followedByViewer.has(u.id)).map(
      (u) => ({
        ...u,
        isFollowing: true,
      }),
    );
    return paginate(list, q.page, q.pageSize);
  },
};
