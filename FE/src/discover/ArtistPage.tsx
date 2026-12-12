import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import type { ArtworkStats } from '../artworks/types';
import { useAuth } from '../auth/auth-context';
import { ReportButton } from '../social/ReportDialog';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { ArtistEvents } from '../events/ArtistEvents';
import { ApiError } from '../lib/api';
import { conversationsApi } from '../social/conversations/conversations-api';
import { FollowButton } from '../social/follows/FollowButton';
import { FollowStats } from '../social/follows/FollowStats';
import type { FollowStats as FollowStatsData } from '../social/follows/types';
import { SalesStatistics } from '../studio/SalesStatistics';
import { summaryApi, type PublicSalesStats } from '../studio/summary-api';
import { ArtistMoments } from './ArtistMoments';
import { ArtworkFeed } from './ArtworkFeed';
import { PROFILE_TYPE_LABEL, sellersApi, type SellerProfile } from './sellers-api';

const SOCIAL_LABEL = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  website: 'Website',
} as const;

/**
 * Trang hồ sơ công khai của nghệ sĩ / gallery (Figma "My Profile - Artists Home"): ảnh đại diện lớn,
 * tên + dấu xác minh, @slug, loại hồ sơ, địa điểm, giới thiệu; bên phải số liệu và nút; dưới là tab
 * Tác phẩm / Moments / Sự kiện / Giới thiệu.
 */
export function ArtistPage() {
  const { slug = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab');
  const tab =
    tabParam === 'about' || tabParam === 'events' || tabParam === 'moments' ? tabParam : 'artworks';
  const [p, setP] = useState<SellerProfile | null>(null);
  const [stats, setStats] = useState<ArtworkStats | null>(null);
  const [followStats, setFollowStats] = useState<FollowStatsData | null>(null);
  const [sales, setSales] = useState<PublicSalesStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [prevSlug, setPrevSlug] = useState(slug);
  if (prevSlug !== slug) {
    setPrevSlug(slug);
    setP(null);
    setStats(null);
    setFollowStats(null);
    setSales(null);
    setError(null);
  }

  const sellerUserId = p?.userId;
  useEffect(() => {
    if (!sellerUserId) return;
    const ctrl = new AbortController();
    summaryApi.publicSales(sellerUserId, ctrl.signal).then(
      (r) => setSales(r),
      () => undefined,
    );
    return () => ctrl.abort();
  }, [sellerUserId]);

  useEffect(() => {
    const ctrl = new AbortController();
    sellersApi.get(slug, ctrl.signal).then(
      (res) => {
        setP(res);
        setError(null);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được hồ sơ');
      },
    );
    publicApi.stats(slug, ctrl.signal).then(
      (r) => setStats(r),
      () => undefined,
    );
    return () => ctrl.abort();
  }, [slug]);

  if (error) {
    return (
      <div className="empty">
        <p className="empty__title">{error}</p>
        <Link to="/home?tab=profiles" className="btn btn--outline">
          Xem các nghệ sĩ khác
        </Link>
      </div>
    );
  }
  if (!p) {
    return (
      <div className="page-center" style={{ minHeight: 320 }} role="status">
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }

  const isOwner = user?.id === p.userId;
  const verified = p.verificationStatus === 'verified';
  const links = [
    ...Object.entries(p.socialLinks ?? {})
      .filter(([, url]) => url)
      .map(([k, url]) => ({
        title: SOCIAL_LABEL[k as keyof typeof SOCIAL_LABEL] ?? k,
        url: url as string,
      })),
    ...p.websites.map((w) => ({ title: w.title, url: w.url })),
  ];

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function messageArtist() {
    if (!p || openingChat) return;
    if (!user) {
      navigate('/login', { state: { from: `/artists/${p.slug}` } });
      return;
    }
    setOpeningChat(true);
    setChatError(null);
    try {
      const conversation = await conversationsApi.open(p.userId);
      navigate(`/messages/${conversation.id}`);
    } catch (e: unknown) {
      setChatError(e instanceof ApiError ? e.message : 'Không mở được hội thoại');
    } finally {
      setOpeningChat(false);
    }
  }

  return (
    <div className="artist">
      <section className="artist__top">
        <div className="artist__left">
          <div className="artist__avatar">
            <Avatar name={p.displayName} url={p.avatarUrl} size={142} />
          </div>
          <div className="artist__names">
            <h1 className="artist__name">
              {p.displayName}
              {verified && (
                <span className="artist__verified" title="Đã xác minh" aria-label="đã xác minh">
                  ✓
                </span>
              )}
            </h1>
            <p className="artist__handle">@{p.slug}</p>
            <p className="artist__role">{PROFILE_TYPE_LABEL[p.profileType]}</p>
            {p.location && (
              <p className="artist__loc">
                <Icon name="pin" size={15} /> {p.location}
              </p>
            )}
            {stats && (
              <p className="artist__substats">
                {stats.soldCount} đã bán · {stats.likeCount} lượt tym
              </p>
            )}
            {p.bio && <p className="artist__headline">{p.bio.split('\n')[0]}</p>}
          </div>
        </div>
        <div className="artist__right">
          <dl className="artist__stats">
            <div>
              <dt>tác phẩm</dt>
              <dd>{stats ? stats.artworkCount : '…'}</dd>
            </div>
            <FollowStats
              userId={p.userId}
              variant="columns"
              stats={followStats}
              onStatsLoaded={setFollowStats}
            />
          </dl>
          <div className="artist__actions">
            {isOwner ? (
              <Link to="/profile" className="artist__btn">
                <Icon name="edit" size={18} /> Sửa hồ sơ
              </Link>
            ) : (
              <>
                <FollowButton
                  userId={p.userId}
                  initialFollowing={followStats?.isFollowing ?? false}
                  className="artist__follow-btn"
                  onChange={(following, followerCount) =>
                    setFollowStats((prev) => ({
                      followerCount,
                      followingCount: prev?.followingCount ?? 0,
                      isFollowing: following,
                    }))
                  }
                />
                <button
                  type="button"
                  className="artist__btn"
                  onClick={() => void messageArtist()}
                  disabled={openingChat}
                >
                  <Icon name="messages" size={18} />
                  {openingChat ? 'Đang mở…' : 'Nhắn tin'}
                </button>
                {user && (
                  <ReportButton
                    targetType="user"
                    targetId={p.userId}
                    className="artist__btn"
                    label="Báo cáo"
                  />
                )}
              </>
            )}
            <button type="button" className="artist__btn" onClick={() => void share()}>
              <Icon name="share" size={18} /> {copied ? 'Đã sao chép link' : 'Chia sẻ hồ sơ'}
            </button>
          </div>
          {chatError && (
            <p className="artist__message-error" role="alert">
              {chatError}
            </p>
          )}
        </div>
      </section>

      <nav className="artist__tabs" role="tablist" aria-label="Nội dung hồ sơ">
        {(
          [
            ['artworks', 'Tác phẩm'],
            ['moments', 'Moments'],
            ['events', 'Sự kiện'],
            ['about', 'Giới thiệu'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            className="x-tab"
            aria-selected={tab === id}
            onClick={() => setParams(id === 'artworks' ? {} : { tab: id }, { replace: true })}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="artist__body" role="tabpanel">
        {tab === 'artworks' ? (
          <ArtworkFeed
            query={{ sellerSlug: p.slug, sort: 'newest' }}
            empty={
              <div className="empty">
                <p className="empty__title">{p.displayName} chưa đăng tác phẩm nào.</p>
                {isOwner && (
                  <Link to="/studio/artworks/new" className="btn btn--primary">
                    Đăng tác phẩm đầu tiên
                  </Link>
                )}
              </div>
            }
          />
        ) : tab === 'moments' ? (
          <ArtistMoments userId={p.userId} name={p.displayName} isOwner={isOwner} />
        ) : tab === 'events' ? (
          <ArtistEvents organizerId={p.userId} name={p.displayName} isOwner={isOwner} />
        ) : (
          <>
            <div className="artist__about">
              <section>
                <h2>Giới thiệu</h2>
                <p>{p.bio || 'Nghệ sĩ chưa viết giới thiệu.'}</p>
              </section>
              {links.length > 0 && (
                <section>
                  <h2>Liên kết</h2>
                  <ul>
                    {links.map((l) => (
                      <li key={l.url}>
                        <a href={l.url} target="_blank" rel="noreferrer noopener">
                          {l.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section>
                <h2>Tham gia Artium</h2>
                <p>{new Date(p.createdAt).toLocaleDateString('vi-VN')}</p>
              </section>
            </div>
            {sales && (
              <div className="artist__sales">
                <SalesStatistics name={p.displayName} stats={sales} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
