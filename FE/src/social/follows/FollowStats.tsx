import { useEffect, useState } from 'react';
import { followsApi } from '../social-api';
import { FollowListDialog } from './FollowListDialog';
import type { FollowListTab, FollowStats as FollowStatsData } from './types';

interface FollowStatsProps {
  userId: string;
  /** Có thể truyền sẵn từ cha để hiển thị ngay (không bắt buộc). */
  stats?: FollowStatsData | null;
  onStatsLoaded?: (stats: FollowStatsData) => void;
  /** 'inline' cho trang ProfilePage; 'columns' để ghép trực tiếp vào <dl className="artist__stats">. */
  variant?: 'inline' | 'columns';
}

/**
 * Hiển thị "12 người theo dõi · 3 đang theo dõi" (hoặc 2 cột trong <dl>); bấm vào từng số để mở FollowListDialog.
 */
export function FollowStats({
  userId,
  stats: externalStats,
  onStatsLoaded,
  variant = 'inline',
}: FollowStatsProps) {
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

  const followers = data ? data.followerCount : variant === 'columns' ? '…' : 0;
  const following = data ? data.followingCount : variant === 'columns' ? '…' : 0;

  return (
    <>
      {variant === 'columns' ? (
        <>
          <div>
            <dt>người theo dõi</dt>
            <dd>
              <button
                type="button"
                className="artist__stat-btn"
                aria-label={`${followers} người theo dõi`}
                onClick={() => setDialogTab('followers')}
              >
                {followers}
              </button>
            </dd>
          </div>
          <div>
            <dt>đang theo dõi</dt>
            <dd>
              <button
                type="button"
                className="artist__stat-btn"
                aria-label={`${following} đang theo dõi`}
                onClick={() => setDialogTab('following')}
              >
                {following}
              </button>
            </dd>
          </div>
        </>
      ) : (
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
      )}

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
