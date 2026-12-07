import { useEffect, useState, type ReactNode } from 'react';
import { publicApi, type PublicQuery } from '../artworks/artworks-api';
import { reactionsApi, type ReactionState } from '../social/social-api';
import { ArtCard } from './ArtCard';
import { FeedFooter } from './FeedFooter';
import { useInfinite } from './useInfinite';

const PAGE_SIZE = 20;

/**
 * Lưới tác phẩm dạng masonry, tự tải thêm khi cuộn gần cuối (ghi chú Figma: "load more contents
 * automatically when user scroll down"). Đổi `query` => tải lại từ đầu.
 */
export function ArtworkFeed({ query, empty }: { query: PublicQuery; empty: ReactNode }) {
  const key = JSON.stringify(query);
  const feed = useInfinite(key, (page, signal) =>
    publicApi.list({ ...query, page, pageSize: PAGE_SIZE }, signal),
  );
  // Số tym + đã tym chưa: 1 request cho mỗi trang tác phẩm vừa tải (không gọi riêng từng thẻ)
  const [reactions, setReactions] = useState<Record<string, ReactionState>>({});
  const missing = feed.items.filter((a) => !(a.id in reactions)).map((a) => a.id);
  const missingKey = missing.join(',');
  useEffect(() => {
    if (!missingKey) return;
    let alive = true;
    reactionsApi.status('artwork', missingKey.split(',').slice(0, 100)).then(
      (r) => alive && setReactions((prev) => ({ ...prev, ...r })),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [missingKey]);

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
      <div className="x-masonry" aria-busy={feed.loading || undefined}>
        {feed.items.map((a) => (
          <ArtCard key={a.id} a={a} reaction={reactions[a.id]} />
        ))}
        {feed.items.length === 0 &&
          Array.from({ length: 10 }, (_, i) => (
            <div
              key={i}
              className="x-card x-card--ghost"
              style={{ aspectRatio: i % 3 ? '4 / 5' : '1 / 1' }}
            />
          ))}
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
