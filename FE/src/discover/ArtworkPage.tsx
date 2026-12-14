import { useEffect, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import { sellersApi } from './sellers-api';
import type { ArtworkStats, PublicArtwork } from '../artworks/types';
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
import type { FollowStats } from '../social/follows/types';
import { followsApi, reactionsApi, type ReactionState } from '../social/social-api';
import { ArtCard } from './ArtCard';
import { priceLabel } from './price';
import { BuyBox } from '../commerce/BuyBox';
import { BUYER_ONLY_NOTE, canBuy } from '../lib/roles';

const SHIPPING_LABEL = { box: 'Đóng hộp', crate: 'Đóng thùng gỗ', tube: 'Cuộn trong ống' } as const;
const SHIPPING_SHORT = { box: 'đóng hộp', crate: 'thùng gỗ', tube: 'ống cuộn' } as const;
/** Từ bao nhiêu lượt tym thì gắn nhãn "Nổi bật" (giống thẻ ở trang Khám phá). */
const TRENDING_LIKES = 5;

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
  const [artistFollow, setArtistFollow] = useState<FollowStats | null>(null);
  const [artistWorks, setArtistWorks] = useState<ArtworkStats | null>(null);
  const [artistCity, setArtistCity] = useState<string | null>(null);
  const [descOpen, setDescOpen] = useState(false);
  const [openingInquiry, setOpeningInquiry] = useState(false);
  const [inquiryError, setInquiryError] = useState<string | null>(null);

  const sellerId = a?.sellerId;
  const sellerSlug = a?.seller?.slug;
  useEffect(() => {
    if (!sellerId) return;
    let alive = true;
    followsApi
      .stats(sellerId)
      .then((st) => {
        if (!alive) return;
        setArtistFollow(st);
        setFollowingArtist(st.isFollowing);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [sellerId, user?.id]);
  // Số liệu nghệ sĩ dưới tên (tác phẩm, đã bán) + nơi gửi hàng
  useEffect(() => {
    if (!sellerSlug) return;
    const ctrl = new AbortController();
    publicApi.stats(sellerSlug, ctrl.signal).then(setArtistWorks, () => undefined);
    sellersApi.get(sellerSlug, ctrl.signal).then(
      (p) => setArtistCity(p.location),
      () => undefined,
    );
    return () => ctrl.abort();
  }, [sellerSlug]);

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
  const likes = reaction ?? { liked: false, count: a.likeCount ?? 0 };
  const trending = isPublic && likes.count >= TRENDING_LIKES;
  const images = a.images.length ? a.images : [];
  const go = (d: number) =>
    images.length > 1 && setActive((i) => (i + d + images.length) % images.length);
  const onGalleryKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  };
  const weight = a.weightKg
    ? `${String(fromKg(a.weightKg, a.weightUnit)).replace('.', ',')} ${a.weightUnit === 'lb' ? 'lbs' : 'kg'}`
    : null;
  // Thông số theo Figma: kích thước + khối lượng, năm / ấn bản + gửi từ, chất liệu cả hàng
  const specs: { label: string; value: string; wide?: boolean }[] = [
    { label: 'Kích thước (C × R × S)', value: formatDimensions(a) },
    { label: 'Khối lượng', value: weight ?? '—' },
    {
      label: 'Năm sáng tác / Ấn bản',
      value: `${a.creationYear ?? '—'}${a.edition ? ` / ${a.edition}` : ''}`,
    },
    { label: 'Gửi từ', value: artistCity ?? '—' },
    { label: 'Chất liệu', value: a.medium || '—', wide: true },
  ];
  const services = [
    {
      icon: 'truck' as const,
      text: (
        <>
          Giao toàn quốc
          {a.shipping?.method && (
            <>
              , <strong>{SHIPPING_SHORT[a.shipping.method]}</strong>
            </>
          )}
        </>
      ),
      title: a.shipping?.method ? SHIPPING_LABEL[a.shipping.method] : undefined,
    },
    {
      icon: 'image' as const,
      text: a.isFramed ? 'Có khung trang trí đi kèm' : 'Bán không kèm khung',
    },
    { icon: 'shield' as const, text: 'Thanh toán an toàn qua VNPay' },
  ];
  const desc = a.description ?? '';
  const longDesc = desc.length > 220 || desc.split('\n').length > 3;

  return (
    <div className="aw">
      {isOwner && a.status !== 'published' && a.status !== 'sold_out' && (
        <p className="alert alert--info aw__notice">
          Đây là bản xem trước — tác phẩm đang ở trạng thái nháp, người khác chưa thấy.
        </p>
      )}

      <div className="aw__grid">
        {/* Ảnh: khung xám cao hết màn, mũi tên 2 bên + chấm chỉ ảnh đang xem (Figma) */}
        <section
          className="aw-gallery"
          aria-label="Ảnh tác phẩm"
          aria-roledescription="trình xem ảnh"
          tabIndex={images.length > 1 ? 0 : undefined}
          onKeyDown={onGalleryKey}
        >
          <button
            type="button"
            className="aw-gallery__back"
            aria-label="Quay lại"
            onClick={() => navigate(-1)}
          >
            <Icon name="arrowLeft" size={18} />
          </button>
          <div className="aw-gallery__stage">
            {img ? (
              <img
                key={img.id}
                src={img.fullUrl}
                alt={
                  images.length > 1 ? `${a.title} — ảnh ${active + 1}/${images.length}` : a.title
                }
                onLoad={(e) => e.currentTarget.setAttribute('data-loaded', '')}
              />
            ) : (
              <span>Chưa có ảnh</span>
            )}
          </div>
          {images.length > 1 && (
            <>
              <button
                type="button"
                className="aw-gallery__nav aw-gallery__nav--prev"
                aria-label="Ảnh trước"
                onClick={() => go(-1)}
              >
                <Icon name="chevronLeft" size={20} />
              </button>
              <button
                type="button"
                className="aw-gallery__nav aw-gallery__nav--next"
                aria-label="Ảnh sau"
                onClick={() => go(1)}
              >
                <Icon name="chevronRight" size={20} />
              </button>
              <div className="aw-gallery__dots">
                {images.map((im, i) => (
                  <button
                    key={im.id}
                    type="button"
                    aria-label={`Xem ảnh ${i + 1}`}
                    aria-current={i === active || undefined}
                    onClick={() => setActive(i)}
                  />
                ))}
              </div>
            </>
          )}
        </section>

        <aside className="aw-info">
          <div className="aw-info__badges">
            {trending && <span className="aw-badge aw-badge--trend">🔥 Nổi bật</span>}
            <span className="aw-badge" data-tone={status.tone}>
              {status.label}
            </span>
          </div>
          <h1 className="aw-info__title">{a.title}</h1>

          {a.seller && (
            <div className="aw-artist">
              <Link to={`/artists/${a.seller.slug}`} className="aw-artist__avatar">
                <Avatar name={a.seller.displayName} url={a.seller.avatarUrl} size={56} />
              </Link>
              <div className="aw-artist__body">
                <Link to={`/artists/${a.seller.slug}`} className="aw-artist__name">
                  {a.seller.displayName}
                  {a.seller.isVerified && (
                    <span className="aw-artist__verified" title="Nghệ sĩ đã xác minh">
                      <Icon name="badgeCheck" size={18} />
                      <span className="sr-only">đã xác minh</span>
                    </span>
                  )}
                </Link>
                <ul className="aw-artist__stats">
                  <li>
                    <Icon name="users" size={14} />
                    {compactCount(artistFollow?.followerCount ?? 0)} người theo dõi
                  </li>
                  <li>
                    <Icon name="tag" size={14} />
                    {compactCount(artistWorks?.soldCount ?? 0)} tác phẩm đã bán
                  </li>
                  <li>
                    <Icon name="grid" size={14} />
                    {compactCount(artistWorks?.artworkCount ?? 0)} tác phẩm
                  </li>
                </ul>
              </div>
              {!isOwner && (
                <FollowButton
                  userId={a.sellerId}
                  initialFollowing={followingArtist}
                  onChange={(next) => setFollowingArtist(next)}
                />
              )}
            </div>
          )}
          {a.creatorName && a.creatorName !== a.seller?.displayName && (
            <p className="aw-info__creator">Tác giả: {a.creatorName}</p>
          )}

          <div className="aw-buy" data-tone={status.tone}>
            <div className="aw-buy__main">
              <p className="aw-buy__price" data-sold={sold || undefined}>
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
                <p className="aw-buy__stock">
                  {a.quantityAvailable > 1
                    ? `Còn ${a.quantityAvailable} bản — đặt ngay kẻo lỡ!`
                    : 'Chỉ còn 1 bản duy nhất. Sở hữu ngay!'}
                </p>
              )}
            </div>
            <ul className="aw-services">
              {services.map((sv) => (
                <li key={sv.icon} title={sv.title}>
                  <Icon name={sv.icon} size={18} />
                  <span>{sv.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="aw-actions">
            {isOwner ? (
              <>
                <Link to={`/studio/artworks/${a.id}/edit`} className="btn btn--primary">
                  <Icon name="edit" size={18} /> Sửa tác phẩm
                </Link>
                {a.listingType === 'for_sale' && !sold && (
                  <Link
                    to="/studio/invoices/new"
                    state={{ artwork: { id: a.id, title: a.title, price: a.price } }}
                    className="btn btn--outline"
                  >
                    <Icon name="invoice" size={18} /> Tạo hóa đơn
                  </Link>
                )}
              </>
            ) : a.listingType === 'for_sale' && !sold && a.price && !canBuy(user) && user ? (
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
            ) : a.listingType === 'inquire' && !sold && a.seller ? (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void askAboutArtwork()}
                disabled={openingInquiry}
              >
                <Icon name="messages" size={18} />
                {openingInquiry ? 'Đang mở hội thoại…' : 'Hỏi giá nghệ sĩ'}
              </button>
            ) : null}
            {!isOwner && a.seller && !(a.listingType === 'inquire' && !sold) && (
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => void askAboutArtwork()}
                disabled={openingInquiry}
              >
                <Icon name="messages" size={18} />
                {openingInquiry ? 'Đang mở hội thoại…' : 'Hỏi về tác phẩm'}
              </button>
            )}
          </div>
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

          {isPublic && (
            <div className="aw-social">
              <LikeButton targetType="artwork" targetId={a.id} initial={likes} />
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

          {desc && (
            <section className="aw-section" aria-labelledby="aw-about">
              <h2 id="aw-about" className="aw-label">
                Về tác phẩm
              </h2>
              <p className="aw-desc" data-clamped={(longDesc && !descOpen) || undefined}>
                {desc}
              </p>
              {longDesc && (
                <button
                  type="button"
                  className="btn-link aw-desc__more"
                  aria-expanded={descOpen}
                  onClick={() => setDescOpen((o) => !o)}
                >
                  {descOpen ? 'Thu gọn' : 'Xem thêm'}
                </button>
              )}
            </section>
          )}

          <section className="aw-section aw-section--rule" aria-label="Thông số">
            <dl className="aw-specs">
              {specs.map((sp) => (
                <div key={sp.label} data-wide={sp.wide || undefined}>
                  <dt>{sp.label}</dt>
                  <dd>{sp.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {a.tags.length > 0 && (
            <section className="aw-section" aria-labelledby="aw-tags">
              <h2 id="aw-tags" className="aw-label">
                Thể loại & phong cách
              </h2>
              <div className="chips">
                {a.tags.map((t) => (
                  <Link key={t.id} to={`/home?tag=${t.slug}`} className="chip chip--link">
                    {t.name}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {!isOwner && isPublic && (
            <div className="aw-info__report">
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
        <section className="more-by aw__more" aria-label="Tác phẩm khác của nghệ sĩ">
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
