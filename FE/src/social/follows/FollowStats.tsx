import { useEffect, useState } from 'react';
import { followsApi } from '../social-api';
import { FollowListDialog } from './FollowListDialog';
import type { FollowListTab, FollowStats as FollowStatsData } from './types';

interface FollowStatsProps {
  userId: string;
  /** Có thể truyền sẵn từ cha để hiển thị ngay (không bắt buộc). */
  stats?: FollowStatsData | null;
  onStatsLoaded?: (stats: FollowStatsData) => void;
}

/**
 * Hiển thị "12 người theo dõi · 3 đang theo dõi"; bấm vào từng số để mở FollowListDialog.
 */
export function FollowStats({ userId, stats: externalStats, onStatsLoaded }: FollowStatsProps) {
  const [data, setData] = useState<FollowStatsData | null>(externalStats ?? null);
  const [dialogTab, setDialogTab] = useState<FollowListTab | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [prevExternal, setPrevExternal] = useState(externalStats);
  if (prevExternal !== externalStats) {
    setPrevExternal(externalStats);
    if (externalStats) setData(externalStats);
  }

  useEffect(() => {
    let alive = true;
    followsApi
      .stats(userId)
      .then((res) => {
        if (!alive) return;
        setData(res);
        onStatsLoaded?.(res);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [userId, reloadTick, onStatsLoaded]);

  const followers = data?.followerCount ?? 0;
  const following = data?.followingCount ?? 0;

  return (
    <>
      <div className="follow-stats" aria-label="Thống kê theo dõi">
        <button
          type="button"
          className="follow-stats__btn"
          onClick={() => setDialogTab('followers')}
        >
          <strong>{followers}</strong> người theo dõi
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          className="follow-stats__btn"
          onClick={() => setDialogTab('following')}
        >
          <strong>{following}</strong> đang theo dõi
        </button>
      </div>

      {dialogTab && (
        <FollowListDialog
          userId={userId}
          initialTab={dialogTab}
          onClose={() => setDialogTab(null)}
          onFollowChange={() => setReloadTick((n) => n + 1)}
        />
      )}
    </>
  );
}
