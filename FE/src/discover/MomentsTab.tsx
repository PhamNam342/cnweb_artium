import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { MomentFeed } from '../social/moments/MomentFeed';
import { momentsApi } from '../social/social-api';

type Scope = 'all' | 'following';
const SCOPES: { id: Scope; label: string }[] = [
  { id: 'all', label: 'Mọi người' },
  { id: 'following', label: 'Đang theo dõi' },
];

/** Tab "Moments" ở trang Khám phá: moment còn hạn (24 giờ) của mọi người hoặc người mình theo dõi. */
export function MomentsTab({ signedIn }: { signedIn: boolean }) {
  const [scope, setScope] = useState<Scope>('all');
  const load = useCallback(
    (page: number, signal: AbortSignal) => momentsApi.feed(scope, page, signal),
    [scope],
  );

  return (
    <div className="explore-moments">
      <div className="explore-moments__bar">
        {signedIn && (
          <div className="tabs" role="tablist" aria-label="Phạm vi moment">
            {SCOPES.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={scope === s.id}
                className="tab"
                onClick={() => setScope(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
        {signedIn && (
          <Link to="/moments" className="btn btn--outline">
            Moments của tôi
          </Link>
        )}
      </div>
      <MomentFeed
        key={scope}
        load={load}
        showAuthor
        empty={
          <div className="empty">
            <p className="empty__title">
              {scope === 'following'
                ? 'Những người bạn theo dõi chưa có moment nào trong 24 giờ qua.'
                : 'Chưa có moment nào trong 24 giờ qua.'}
            </p>
            {scope === 'following' && (
              <button type="button" className="btn btn--outline" onClick={() => setScope('all')}>
                Xem moment của mọi người
              </button>
            )}
          </div>
        }
      />
    </div>
  );
}
