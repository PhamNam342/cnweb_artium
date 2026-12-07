import type { ReactNode } from 'react';
import { FeedFooter } from './FeedFooter';
import { ProfileCard } from './ProfileCard';
import { sellersApi, type SellerListQuery } from './sellers-api';
import { useInfinite } from './useInfinite';

/** Lưới thẻ nghệ sĩ 4 cột (Figma tab "Profiles"), tự tải thêm khi cuộn. */
export function ProfilesFeed({ query, empty }: { query: SellerListQuery; empty: ReactNode }) {
  const feed = useInfinite(JSON.stringify(query), (page, signal) =>
    sellersApi.list({ ...query, page, pageSize: 12 }, signal),
  );
  if (feed.error && feed.items.length === 0) {
    return (
      <p className="alert alert--error" role="alert">
        {feed.error}
      </p>
    );
  }
  if (feed.total === 0) return <>{empty}</>;
  return (
    <>
      <div className="p-grid" aria-busy={feed.loading || undefined}>
        {feed.items.map((s) => (
          <ProfileCard key={s.id} s={s} />
        ))}
        {feed.items.length === 0 &&
          Array.from({ length: 8 }, (_, i) => <div key={i} className="p-card p-card--ghost" />)}
      </div>
      <FeedFooter
        sentinel={feed.sentinel}
        count={feed.items.length}
        hasMore={feed.hasMore}
        loading={feed.loading}
        error={feed.error}
        onRetry={feed.retry}
      />
    </>
  );
}
