import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import type { PublicArtwork } from '../artworks/types';
import { formatDimensions, formatVnd, fromKg } from '../artworks/units';
import { useAuth } from '../auth/auth-context';
import { ReportButton } from '../social/ReportDialog';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { ApiError } from '../lib/api';
import { CommentsDialog } from '../social/comments/CommentsDialog';
import { FollowButton } from '../social/follows/FollowButton';
import { conversationsApi } from '../social/conversations/conversations-api';
import { compactCount } from '../social/reactions/count';
import { LikeButton } from '../social/reactions/LikeButton';
import { followsApi, reactionsApi, type ReactionState } from '../social/social-api';
import { ArtCard } from './ArtCard';
import { priceLabel } from './price';
import { BuyBox } from '../commerce/BuyBox';
import { BUYER_ONLY_NOTE, canBuy } from '../lib/roles';

const SHIPPING_LABEL = { box: 'Đóng hộp', crate: 'Đóng thùng gỗ', tube: 'Cuộn trong ống' } as const;

/** Trang chi tiết tác phẩm (người xem). Chủ tác phẩm xem được cả bản nháp để xem trước. */
export function ArtworkPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [a, setA] = useState<PublicArtwork | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [more, setMore] = useState<PublicArtwork[]>([]);
  const [reaction, setReaction] = useState<ReactionState | null>(null);
  const [comments, setComments] = useState(false);
  const [followingArtist, setFollowingArtist] = useState(false);
  const [openingInquiry, setOpeningInquiry] = useState(false);
  const [inquiryError, setInquiryError] = useState<string | null>(null);

  const sellerId = a?.sellerId;
  useEffect(() => {
    if (!sellerId || user?.id === sellerId) return;
    let alive = true;
    followsApi
      .stats(sellerId)
      .then((st) => alive && setFollowingArtist(st.isFollowing))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [sellerId, user?.id]);

  useEffect(() => {
    let alive = true;
    publicApi
      .get(id)
      .then((res) => {
        if (!alive) return;
        setA(res);
        setActive(0);
        reactionsApi
          .get('artwork', res.id)
          .then((r) => alive && setReaction(r))
          .catch(() => undefined);
        if (res.seller) {
          publicApi
            .list({ sellerSlug: res.seller.slug, pageSize: 5 })
            .then((p) => alive && setMore(p.items.filter((x) => x.id !== res.id).slice(0, 4)))
            .catch(() => undefined);
        }
      })
      .catch(
        (e: unknown) =>
          alive && setError(e instanceof ApiError ? e.message : 'Không tải được tác phẩm'),
      );
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) {
    return (
      <div className="empty">
        <p className="empty__title">{error}</p>
        <Link to="/home" className="btn btn--outline">
          Về trang Khám phá
        </Link>
      </div>
    );
  }
  if (!a) {
    return (
      <div className="page-center" style={{ minHeight: 320 }} role="status">
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }

  const img = a.images[active] ?? a.coverImage;
  const isOwner = user?.id === a.sellerId;
  const sold = a.status === 'sold_out' || a.listingType === 'sold';
  const isPublic = a.status === 'published' || a.status === 'sold_out';

  async function askAboutArtwork() {
    if (!user || !a.seller) {
      navigate('/login', { state: { from: `/artworks/${a.id}` } });
      return;
    }
    if (openingInquiry) return;
    setOpeningInquiry(true);
    setInquiryError(null);
    try {
      const conversation = await conversationsApi.open(a.sellerId);
      await conversationsApi.send(conversation.id, {
        type: 'artwork_share',
        artworkId: a.id,
      });
      navigate(`/messages/${conversation.id}`);
    } catch (e: unknown) {
      setInquiryError(e instanceof ApiError ? e.message : 'Không gửi được câu hỏi về tác phẩm');
    } finally {
      setOpeningInquiry(false);
    }
  }
  const status = sold
    ? { tone: 'muted', label: 'Đã bán' }
    : a.listingType === 'for_sale'
      ? { tone: 'ok', label: 'Đang bán' }
      : a.listingType === 'inquire'
        ? { tone: 'info', label: 'Liên hệ để hỏi giá' }
        : { tone: 'muted', label: 'Chỉ trưng bày' };
  const commentCount = a.commentCount ?? 0;
  const facts: [string, string][] = [
    ['Năm sáng tác', a.creationYear ? String(a.creationYear) : '—'],
    ['Chất liệu', a.medium || '—'],
    ['Kích thước', formatDimensions(a)],
    ...(a.weightKg
      ? ([
          [
            'Khối lượng',
            `${String(fromKg(a.weightKg, a.weightUnit)).replace('.', ',')} ${a.weightUnit === 'lb' ? 'lbs' : 'kg'}`,
          ],
        ] as [string, string][])
      : []),
    ['Khung', a.isFramed ? 'Có khung' : 'Không khung'],
    ...(a.edition ? ([['Ấn bản', a.edition]] as [string, string][]) : []),
    ...(a.shipping?.method
      ? ([['Đóng gói', SHIPPING_LABEL[a.shipping.method]]] as [string, string][])
      : []),
  ];

  return (
    <div className="artwork-page">
      <button type="button" className="btn-link back-link" onClick={() => navigate(-1)}>
        <Icon name="arrowLeft" size={16} /> Quay lại
      </button>

      {isOwner && a.status !== 'published' && a.status !== 'sold_out' && (
        <p className="alert alert--info">
          Đây là bản xem trước — tác phẩm đang ở trạng thái nháp, người khác chưa thấy.
        </p>
      )}

      <div className="artwork-page__grid">
        <section className="gallery" aria-label="Ảnh tác phẩm">
          <div className="gallery__main">
            {img ? (
              <img
                src={img.fullUrl}
                alt={a.title}
                onLoad={(e) => e.currentTarget.setAttribute('data-loaded', '')}
              />
            ) : (
              <span>Chưa có ảnh</span>
            )}
          </div>
          {a.images.length > 1 && (
            <div className="gallery__thumbs">
              {a.images.map((im, i) => (
                <button
                  key={im.id}
                  type="button"
                  aria-label={`Ảnh ${i + 1}`}
                  aria-pressed={i === active}
                  onClick={() => setActive(i)}
                >
                  <img src={im.thumbUrl} alt="" />
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="artwork-info">
          <span className="artwork-info__status" data-tone={status.tone}>
            {status.label}
          </span>
          <h1>{a.title}</h1>
          {a.seller && (
            <div className="artist-chip__row">
              <Link to={`/artists/${a.seller.slug}`} className="artist-chip artist-chip--lg">
                <Avatar name={a.seller.displayName} url={a.seller.avatarUrl} size={56} />
                <div>
                  <strong>
                    {a.seller.displayName}
                    {a.seller.isVerified && (
                      <span className="verified" aria-label="đã xác minh">
                        {' '}
                        ✓
                      </span>
                    )}
                  </strong>
                  <span>artium.vn/{a.seller.slug}</span>
                </div>
              </Link>
              <FollowButton
                userId={a.sellerId}
                initialFollowing={followingArtist}
                onChange={(next) => setFollowingArtist(next)}
              />
            </div>
          )}
          {a.creatorName && a.creatorName !== a.seller?.displayName && (
            <p className="artwork-info__creator">Tác giả: {a.creatorName}</p>
          )}
          <div className="buy-card" data-tone={status.tone}>
            <p className="buy-card__price" data-sold={sold || undefined}>
              <i aria-hidden="true" />
              {priceLabel(a)}
            </p>
            {a.listingType === 'sold' && a.saleRecord?.soldPrice && (
              <p className="field__hint">
                Đã bán {formatVnd(a.saleRecord.soldPrice)} ₫
                {a.saleRecord.soldAt &&
                  ` · ${new Date(a.saleRecord.soldAt).toLocaleDateString('vi-VN')}`}
              </p>
            )}
            {a.listingType === 'for_sale' && !sold && a.quantityAvailable > 0 && (
              <p className="buy-card__stock">
                {a.quantityAvailable > 1
                  ? `Còn ${a.quantityAvailable} bản — đặt ngay kẻo lỡ!`
                  : 'Chỉ còn 1 bản duy nhất.'}
              </p>
            )}
            {isOwner ? (
              <Link to={`/studio/artworks/${a.id}/edit`} className="btn btn--outline">
                Sửa tác phẩm
              </Link>
            ) : a.listingType === 'for_sale' && !sold && a.price && !canBuy(user) ? (
              <p className="buy-box__note" role="note">
                {BUYER_ONLY_NOTE}
              </p>
            ) : a.listingType === 'for_sale' && !sold && a.price ? (
              <BuyBox
                item={{
                  artworkId: a.id,
                  title: a.title,
                  coverImageUrl: a.coverImage?.url ?? null,
                  unitPrice: a.price,
                  sellerName: a.seller?.displayName ?? null,
                }}
                available={a.quantityAvailable}
                signedIn={Boolean(user)}
              />
            ) : a.listingType === 'inquire' ? (
              <button type="button" className="btn btn--dark" disabled title="Sắp ra mắt">
                Hỏi giá nghệ sĩ
              </button>
            ) : null}
            {!isOwner && a.seller && (
              <button
                type="button"
                className="btn btn--outline artwork-inquiry"
                onClick={() => void askAboutArtwork()}
                disabled={openingInquiry}
              >
                <Icon name="messages" size={18} />
                {openingInquiry ? 'Đang mở hội thoại…' : 'Hỏi về tác phẩm'}
              </button>
            )}
            {inquiryError && (
              <p className="artwork-inquiry__error" role="alert">
                {inquiryError}
              </p>
            )}
            {isOwner && a.moderation && (
              <p className="alert alert--error" role="status">
                Tác phẩm đang bị quản trị viên ẩn
                {a.moderation.reason ? `: ${a.moderation.reason}` : ''}. Người khác không xem và mua
                được.
              </p>
            )}
          </div>

          {isPublic && (
            <div className="artwork-social">
              <LikeButton
                targetType="artwork"
                targetId={a.id}
                initial={reaction ?? { liked: false, count: a.likeCount ?? 0 }}
              />
              <button
                type="button"
                className="like-btn like-btn--md"
                aria-label={`Xem bình luận (${commentCount})`}
                onClick={() => setComments(true)}
              >
                <Icon name="comment" size={20} />
                <span>{compactCount(commentCount)} bình luận</span>
              </button>
            </div>
          )}

          {a.description && (
            <section className="artwork-info__section" aria-labelledby="aw-about">
              <h2 id="aw-about" className="artwork-info__label">
                Về tác phẩm
              </h2>
              <p className="artwork-info__desc">{a.description}</p>
            </section>
          )}

          <h2 className="artwork-info__label artwork-info__label--rule">Thông số</h2>
          <dl className="facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>

          {a.tags.length > 0 && (
            <div className="chips artwork-info__tags">
              {a.tags.map((t) => (
                <Link key={t.id} to={`/home?tag=${t.slug}`} className="chip chip--link">
                  {t.name}
                </Link>
              ))}
            </div>
          )}

          {user && !isOwner && isPublic && (
            <div className="artwork-info__report">
              <ReportButton targetType="artwork" targetId={a.id} />
            </div>
          )}
        </aside>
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

      {more.length > 0 && a.seller && (
        <section className="more-by" aria-label="Tác phẩm khác của nghệ sĩ">
          <h2>Tác phẩm khác của {a.seller.displayName}</h2>
          <div className="more-by__grid">
            {more.map((x) => (
              <ArtCard key={x.id} a={x} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
