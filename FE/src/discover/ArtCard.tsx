import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PublicArtwork } from '../artworks/types';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { CommentsDialog } from '../social/comments/CommentsDialog';
import { compactCount } from '../social/reactions/count';
import { LikeButton } from '../social/reactions/LikeButton';
import type { ReactionState } from '../social/social-api';
import { priceLabel } from './price';

/** Từ bao nhiêu lượt tym thì gắn nhãn "Nổi bật" trên ảnh. */
const TRENDING_LIKES = 5;

/**
 * Thẻ tác phẩm trên lưới Khám phá (Figma "Content Thumbnails [WEB]"): ảnh giữ tỉ lệ gốc, nhãn nổi bật
 * góc dưới trái, giá góc dưới phải; bên dưới là nghệ sĩ, tên tác phẩm, số tym và số bình luận
 * (bấm bình luận => hộp thoại bình luận).
 */
export function ArtCard({ a, reaction }: { a: PublicArtwork; reaction?: ReactionState }) {
  const [comments, setComments] = useState(false);
  const cover = a.coverImage;
  const ratio = cover ? `${cover.width} / ${cover.height}` : '4 / 5';
  const sold = a.status === 'sold_out' || a.listingType === 'sold';
  const artist = a.seller?.displayName ?? a.creatorName ?? 'Nghệ sĩ';
  const likes = reaction ?? { liked: false, count: a.likeCount ?? 0 };
  const trending = likes.count >= TRENDING_LIKES;
  const commentCount = a.commentCount ?? 0;
  return (
    <article className="x-card">
      <Link to={`/artworks/${a.id}`} className="x-card__img" style={{ aspectRatio: ratio }}>
        {cover ? (
          <img
            src={cover.url}
            alt={a.title}
            loading="lazy"
            onLoad={(e) => e.currentTarget.setAttribute('data-loaded', '')}
          />
        ) : (
          <span className="x-card__noimg">Chưa có ảnh</span>
        )}
        <span className="x-card__view" aria-hidden="true">
          Xem chi tiết
        </span>
        <span className="x-card__badges">
          {trending ? <span className="x-card__trend">🔥 Nổi bật</span> : <span />}
          <span className="x-card__price" data-sold={sold || undefined}>
            <i aria-hidden="true" />
            {priceLabel(a)}
          </span>
        </span>
      </Link>
      <div className="x-card__info">
        {a.seller ? (
          <Link to={`/artists/${a.seller.slug}`} className="x-card__artist">
            <Avatar name={artist} url={a.seller.avatarUrl} size={24} />
            <span>{artist}</span>
            {a.seller.isVerified && (
              <span className="x-verified" title="Nghệ sĩ đã xác minh" aria-label="đã xác minh" />
            )}
          </Link>
        ) : (
          <p className="x-card__artist">
            <Avatar name={artist} size={24} />
            <span>{artist}</span>
          </p>
        )}
        <h3 className="x-card__title">
          <Link to={`/artworks/${a.id}`}>{a.title}</Link>
        </h3>
        <div className="x-card__social">
          <LikeButton targetType="artwork" targetId={a.id} initial={likes} size="sm" />
          <button
            type="button"
            className="like-btn like-btn--sm"
            aria-label={`Xem bình luận (${commentCount})`}
            onClick={() => setComments(true)}
          >
            <Icon name="comment" size={16} />
            <span>{compactCount(commentCount)}</span>
          </button>
        </div>
      </div>
      {comments && (
        <CommentsDialog
          targetType="artwork"
          targetId={a.id}
          title={a.title}
          totalCount={commentCount}
          onClose={() => setComments(false)}
        />
      )}
    </article>
  );
}
