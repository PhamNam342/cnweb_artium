export interface FollowActionResult {
  following: boolean;
  followerCount: number;
}

export interface FollowStats {
  followerCount: number;
  followingCount: number;
  isFollowing: boolean;
}

export type FollowListTab = 'followers' | 'following';
