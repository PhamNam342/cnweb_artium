export interface FollowActionView {
  following: boolean;
  followerCount: number;
}

export interface FollowStatsView {
  followerCount: number;
  followingCount: number;
  isFollowing: boolean;
}

export interface FollowUserView {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  sellerSlug: string | null;
  isFollowing: boolean;
}
