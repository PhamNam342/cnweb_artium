import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { MomentFeed } from '../social/moments/MomentFeed';
import { momentsApi } from '../social/social-api';

/** Tab "Moments" trên trang nghệ sĩ: moment còn hạn (24 giờ) của người này. */
export function ArtistMoments({
  userId,
  name,
  isOwner,
}: {
  userId: string;
  name: string;
  isOwner: boolean;
}) {
  const load = useCallback(
    (page: number, signal: AbortSignal) => momentsApi.listByUser(userId, page, signal),
    [userId],
  );
  return (
    <MomentFeed
      key={userId}
      load={load}
      empty={
        <div className="empty">
          <p className="empty__title">
            {isOwner ? 'Bạn' : name} chưa có moment nào trong 24 giờ qua.
          </p>
          {isOwner && (
            <Link to="/moments" className="btn btn--primary">
              Đăng moment
            </Link>
          )}
        </div>
      }
    />
  );
}
