import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import type { PublicArtwork } from '../artworks/types';
import { useAuth } from '../auth/auth-context';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { sellersApi, PROFILE_TYPE_LABEL, type SellerCard } from '../discover/sellers-api';
import { api } from '../lib/api';

/** GET /api/artworks/stats/platform — số liệu thật của sàn (không dùng số minh họa trong Figma). */
interface PlatformStats {
  artworkCount: number;
  soldCount: number;
  artistCount: number;
  averagePrice: number | null;
}

/** Ô ảnh trong dải hero: tác phẩm thật (ảnh bìa + tên nghệ sĩ) hoặc khối màu khi chưa đủ ảnh. */
interface Tile {
  id: string;
  title: string;
  artist: string;
  image: string | null;
}

const TOOLS = [
  {
    id: 'portfolio',
    title: 'Trang portfolio',
    body: 'Trang riêng chuyên nghiệp: giới thiệu bạn, bày tác phẩm đang bán và thu người đăng ký nhận bản tin.',
  },
  {
    id: 'newsletter',
    title: 'Email marketing',
    body: 'Gửi bản tin tới danh bạ khách theo nhóm, xem ai mở thư và bấm vào tác phẩm nào.',
  },
  {
    id: 'sell',
    title: 'Bán ở mọi nơi',
    body: 'Bán trên Artium hoặc gửi hóa đơn cho khách quen; khách thanh toán qua VNPay, bạn theo dõi đơn ở một chỗ.',
  },
  {
    id: 'crm',
    title: 'Danh bạ & phòng xem riêng',
    body: 'Ghi nhớ từng nhà sưu tầm, chia nhóm, và mời khách VIP xem bộ sưu tập riêng trước khi công bố.',
  },
] as const;
type ToolId = (typeof TOOLS)[number]['id'];

const COMMUNITY_COLORS = ['#e2a8d8', '#f5ff6b', '#0f6bff', '#ffd6d6', '#ff6b1a', '#22d877'];

const fmtInt = (n: number) => n.toLocaleString('vi-VN');
const fmtMoney = (n: number) =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr ₫`
    : `${fmtInt(n)} ₫`;

/**
 * Trang giới thiệu (Figma "Homepage - SaaS focused approach"): nền đen; hero + dải tác phẩm xen ô số liệu;
 * khối công cụ có tab (nền xanh nhạt, khung trình duyệt + điện thoại); hai thẻ cho nghệ sĩ / nhà sưu tầm;
 * dải nghệ sĩ cộng đồng; lời kêu gọi; chân trang. Mọi tác phẩm, nghệ sĩ và số liệu lấy từ API thật.
 */
export function LandingPage() {
  const { status } = useAuth();
  const authed = status === 'authenticated';
  const startTo = authed ? '/home' : '/register';
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [works, setWorks] = useState<PublicArtwork[]>([]);
  const [artists, setArtists] = useState<SellerCard[]>([]);

  useEffect(() => {
    const ctrl = new AbortController();
    api<PlatformStats>('/artworks/stats/platform', { signal: ctrl.signal }).then(
      setStats,
      () => undefined,
    );
    publicApi.list({ sort: 'newest', pageSize: 24 }, ctrl.signal).then(
      (r) => setWorks(r.items),
      () => undefined,
    );
    sellersApi.list({ pageSize: 12 }, ctrl.signal).then(
      (r) => setArtists(r.items),
      () => undefined,
    );
    return () => ctrl.abort();
  }, []);

  const tiles: Tile[] = works
    .filter((w) => w.coverImage)
    .map((w) => ({
      id: w.id,
      title: w.title,
      artist: w.seller?.displayName ?? '',
      image: w.coverImage?.url ?? null,
    }));

  return (
    <div className="lp">
      <header className="lp-header">
        <div className="lp-header__left">
          <Link to="/" className="lp-logo">
            ARTIUM
          </Link>
          <nav aria-label="Điều hướng chính" className="lp-header__nav">
            <Link to="/home">Khám phá</Link>
            <a href="#tools">Tính năng</a>
            <a href="#community">Cộng đồng</a>
          </nav>
        </div>
        <div className="lp-header__right">
          {authed ? (
            <Link to="/home" className="lp-btn lp-btn--blue lp-btn--sm">
              Vào Artium
            </Link>
          ) : (
            <>
              <Link to="/login" className="lp-btn lp-btn--white lp-btn--sm">
                Đăng nhập
              </Link>
              <Link to="/register" className="lp-btn lp-btn--blue lp-btn--sm">
                Bắt đầu
              </Link>
            </>
          )}
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <h1 className="lp-hero__title">
            <span>Sáng tác nhiều hơn,</span>
            <span className="lp-muted">Lo toan ít hơn,</span>
            <span>Bán tranh dễ hơn</span>
          </h1>
          <p className="lp-hero__lead">
            Kết nối với cộng đồng nghệ thuật Việt và mở ra cơ hội mới —{' '}
            <strong>tất cả trong một nền tảng</strong>.
          </p>
          <Link to={startTo} className="lp-btn lp-btn--blue">
            {authed ? 'Vào Artium' : 'Bắt đầu'}
          </Link>
        </section>

        <HeroStrip tiles={tiles} stats={stats} />

        <section className="lp-preview" aria-label="Xem trước trang khám phá">
          <BrowserFrame>
            <div className="lp-preview__grid">
              {fill(tiles.length ? tiles : placeholderTiles(12), 24).map((t, i) => (
                <div key={t.id} className="lp-preview__item" data-tall={i % 3 === 1 || undefined}>
                  {t.image ? <img src={t.image} alt="" loading="lazy" /> : <span />}
                </div>
              ))}
            </div>
          </BrowserFrame>
        </section>

        <ToolsSection startTo={startTo} />

        <section className="lp-journey" aria-labelledby="lp-journey-title">
          <h2 id="lp-journey-title" className="lp-h2">
            Dành cho mọi chặng đường nghệ thuật
          </h2>
          <p className="lp-lead">
            Dù bạn sáng tác hay sưu tầm,{' '}
            <strong>Artium gom mọi thứ bạn cần vào một nền tảng.</strong>
          </p>
          <div className="lp-journey__cards">
            <JourneyCard
              title="Cho nghệ sĩ"
              to={authed ? '/studio/summary' : '/register'}
              images={tiles.slice(0, 4)}
            />
            <JourneyCard title="Cho nhà sưu tầm" to="/home" images={tiles.slice(4, 8)} />
          </div>
        </section>

        <Community artists={artists} />

        <section className="lp-cta">
          <h2 className="lp-cta__title">
            <span className="lp-muted">Tương lai nghệ thuật thuộc về người sáng tác.</span>
            <span>Tương lai là Artium.</span>
          </h2>
          <Link to={startTo} className="lp-btn lp-btn--blue">
            {authed ? 'Vào Artium' : 'Bắt đầu'}
          </Link>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer__cols">
          <div>
            <h3>Artium</h3>
            <Link to="/home">Khám phá</Link>
            <Link to="/events">Sự kiện</Link>
            <Link to="/moments">Moments</Link>
          </div>
          <div>
            <h3>Cho nghệ sĩ</h3>
            <Link to="/register">Đăng ký nghệ sĩ</Link>
            <a href="#tools">Công cụ</a>
            <Link to="/studio/site">Trang portfolio</Link>
          </div>
          <div>
            <h3>Tài khoản</h3>
            <Link to="/login">Đăng nhập</Link>
            <Link to="/register">Tạo tài khoản</Link>
          </div>
        </div>
        <p className="lp-footer__copy">© 2026 Artium — Đồ án môn Công nghệ Web, HUST.</p>
      </footer>
    </div>
  );
}

/** Lặp lại danh sách cho đủ n ô (lưới xem trước không bị hở khi ít tác phẩm). */
function fill(list: Tile[], n: number): Tile[] {
  return Array.from({ length: n }, (_, i) => ({ ...list[i % list.length], id: `${i}` }));
}

function placeholderTiles(n: number): Tile[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `ph-${i}`,
    title: '',
    artist: '',
    image: null,
  }));
}

/**
 * Dải hero theo Figma: 8 cột xen kẽ ảnh dọc (383px) và cột "ô số liệu 99px + ảnh 268px".
 * Ô số liệu hiện số thật; ô nào bằng 0 thì ẩn để không khoe số rỗng.
 */
function HeroStrip({ tiles, stats }: { tiles: Tile[]; stats: PlatformStats | null }) {
  const pool = tiles.length ? tiles : placeholderTiles(8);
  const pick = (i: number) => pool[i % pool.length];
  const stat = (value: number | null | undefined, label: string, color: string) =>
    value ? { value, label, color } : null;
  const cards = [
    stat(stats?.artworkCount, 'Tác phẩm đang trưng bày', '#e9a6a9'),
    stat(stats?.soldCount, 'Tác phẩm đã bán', '#22d877'),
    stat(stats?.artistCount, 'Nghệ sĩ', '#80caff'),
    stat(stats?.averagePrice, 'Giá trung bình', '#f5ff6b'),
  ];
  const show = (i: number, k: 0 | 1 | 2 | 3) => {
    const c = cards[k];
    if (!c) return <ArtTile tile={pick(i + 8)} size="short" />;
    return (
      <div className="lp-stat" style={{ background: c.color }}>
        <strong>{k === 3 ? fmtMoney(c.value) : `${fmtInt(c.value)}`}</strong>
        <span>{c.label}</span>
      </div>
    );
  };
  const items: ReactNode[] = [
    <div className="lp-strip__col" key="c0">
      {show(0, 0)}
      <ArtTile tile={pick(0)} size="short" />
    </div>,
    <ArtTile key="t1" tile={pick(1)} size="tall" wide />,
    <div className="lp-strip__col" key="c2">
      <ArtTile tile={pick(2)} size="short" />
      {show(1, 1)}
    </div>,
    <ArtTile key="t3" tile={pick(3)} size="tall" />,
    <div className="lp-strip__col" key="c4">
      {show(2, 2)}
      <ArtTile tile={pick(4)} size="short" />
    </div>,
    <ArtTile key="t5" tile={pick(5)} size="tall" wide />,
    <div className="lp-strip__col" key="c6">
      <ArtTile tile={pick(6)} size="short" />
      {show(3, 3)}
    </div>,
    <ArtTile key="t7" tile={pick(7)} size="tall" />,
  ];
  // Dải chạy ngang vô tận: 2 bản giống nhau nối đuôi, trượt -50% rồi lặp lại; mỗi cột nhấp nhô lệch pha.
  // Bản thứ 2 chỉ để nối liền mạch => ẩn với trình đọc màn hình và không nhận focus (inert).
  return (
    <div className="lp-strip" aria-label="Tác phẩm và số liệu Artium">
      <div className="lp-marquee__track">
        {[0, 1].map((copy) => (
          <div
            key={copy}
            className="lp-marquee__set"
            aria-hidden={copy === 1 || undefined}
            inert={copy === 1 || undefined}
          >
            {items.map((el, i) => (
              <div
                key={i}
                className="lp-bob"
                style={{ '--bob-delay': `${-i * 0.7}s` } as CSSProperties}
              >
                {el}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function ArtTile({ tile, size, wide }: { tile: Tile; size: 'tall' | 'short'; wide?: boolean }) {
  const cls = `lp-tile lp-tile--${size}${wide ? ' lp-tile--wide' : ''}`;
  const body = (
    <>
      {tile.image ? <img src={tile.image} alt={tile.title} loading="lazy" /> : null}
      {tile.artist && <span className="lp-tile__name">{tile.artist}</span>}
    </>
  );
  return tile.image ? (
    <Link to={`/artworks/${tile.id}`} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls} aria-hidden="true">
      {body}
    </div>
  );
}

function BrowserFrame({ children }: { children: ReactNode }) {
  return (
    <div className="lp-browser">
      <div className="lp-browser__bar" aria-hidden="true">
        <i style={{ background: '#e11d48' }} />
        <i style={{ background: '#fbbf24' }} />
        <i style={{ background: '#22c55e' }} />
      </div>
      <div className="lp-browser__screen">{children}</div>
    </div>
  );
}

/** Khối "The Only Art Tools You'll Need": tab dọc bên trái, khung trình duyệt + điện thoại bên phải. */
function ToolsSection({ startTo }: { startTo: string }) {
  const [active, setActive] = useState<ToolId>('portfolio');
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKey(e: KeyboardEvent, idx: number) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = TOOLS[(idx + (e.key === 'ArrowDown' ? 1 : TOOLS.length - 1)) % TOOLS.length];
    setActive(next.id);
    tabRefs.current[next.id]?.focus();
  }

  return (
    <section id="tools" className="lp-tools" aria-labelledby="lp-tools-title">
      <div className="lp-tools__head">
        <h2 id="lp-tools-title" className="lp-h2">
          Mọi công cụ nghệ sĩ <br className="lp-br" />
          cần, ở cùng một nơi
        </h2>
        <p className="lp-lead">
          <strong>Bạn không phải làm một mình</strong> — Artium giúp bạn trưng bày, bán tác phẩm và
          phát triển người theo dõi thật nhẹ nhàng.
        </p>
      </div>
      <div className="lp-tools__body">
        <div className="lp-tools__tabs" role="tablist" aria-orientation="vertical">
          {TOOLS.map((t, i) => {
            const on = t.id === active;
            return (
              <div key={t.id} className="lp-tool" data-active={on || undefined}>
                <button
                  ref={(el) => {
                    tabRefs.current[t.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`lp-tab-${t.id}`}
                  aria-selected={on}
                  aria-controls="lp-tools-panel"
                  tabIndex={on ? 0 : -1}
                  onClick={() => setActive(t.id)}
                  onKeyDown={(e) => onKey(e, i)}
                >
                  {t.title}
                </button>
                {on && <p>{t.body}</p>}
              </div>
            );
          })}
          <Link to={startTo} className="lp-btn lp-btn--white lp-tools__cta">
            Đăng ký
          </Link>
        </div>
        <div
          className="lp-tools__visual"
          id="lp-tools-panel"
          role="tabpanel"
          aria-labelledby={`lp-tab-${active}`}
        >
          <BrowserFrame>
            <ToolMock id={active} />
          </BrowserFrame>
          <div className="lp-phone" aria-hidden="true">
            <div className="lp-phone__island" />
            <ToolMock id={active} compact />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Minh họa giao diện từng công cụ bằng khối màu (không phải ảnh chụp màn hình thật). */
function ToolMock({ id, compact }: { id: ToolId; compact?: boolean }) {
  const lines = (n: number, w = 100) =>
    Array.from({ length: n }, (_, i) => (
      <i key={i} className="lp-mock__line" style={{ width: `${w - i * 12}%` }} />
    ));
  return (
    <div
      className={`lp-mock lp-mock--${id}${compact ? ' lp-mock--compact' : ''}`}
      aria-hidden="true"
    >
      {id === 'portfolio' && (
        <>
          <div className="lp-mock__hero">
            <b />
            {lines(2, 70)}
          </div>
          <div className="lp-mock__cards">
            {Array.from({ length: compact ? 4 : 6 }, (_, i) => (
              <span key={i} />
            ))}
          </div>
          <div className="lp-mock__form">
            <i />
            <em>Đăng ký</em>
          </div>
        </>
      )}
      {id === 'newsletter' && (
        <>
          <div className="lp-mock__mail">
            {lines(1, 50)}
            <span className="lp-mock__banner" />
            {lines(4)}
            <em>Xem tác phẩm</em>
          </div>
          {!compact && (
            <div className="lp-mock__metrics">
              <b>68%</b>
              <small>đã mở</small>
              <b>24%</b>
              <small>đã bấm</small>
            </div>
          )}
        </>
      )}
      {id === 'sell' && (
        <div className="lp-mock__invoice">
          {lines(1, 40)}
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="lp-mock__row">
              <span />
              <i />
              <b />
            </div>
          ))}
          <div className="lp-mock__total">
            <i />
            <em>Thanh toán</em>
          </div>
        </div>
      )}
      {id === 'crm' && (
        <div className="lp-mock__contacts">
          {Array.from({ length: compact ? 5 : 7 }, (_, i) => (
            <div key={i} className="lp-mock__row">
              <span className="lp-mock__avatar" />
              <i />
              <b data-tone={i % 3} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function JourneyCard({ title, to, images }: { title: string; to: string; images: Tile[] }) {
  return (
    <article className="lp-journey__card">
      <div className="lp-journey__media">
        {images.length ? (
          images.map((t) => <img key={t.id} src={t.image ?? ''} alt="" loading="lazy" />)
        ) : (
          <span />
        )}
      </div>
      <div className="lp-journey__foot">
        <h3>{title}</h3>
        <Link to={to} className="lp-btn lp-btn--blue lp-btn--md">
          Tìm hiểu thêm
        </Link>
      </div>
    </article>
  );
}

/** "Join a Curated Community…": dải thẻ màu cuộn ngang, mỗi thẻ là một nghệ sĩ thật trên Artium. */
function Community({ artists }: { artists: SellerCard[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scroll = (dir: 1 | -1) =>
    trackRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });
  if (artists.length === 0) return null;
  return (
    <section id="community" className="lp-community" aria-labelledby="lp-community-title">
      <div className="lp-community__head">
        <h2 id="lp-community-title">
          Gia nhập cộng đồng nghệ sĩ <br className="lp-br" />
          đang tạo dấu ấn trong giới nghệ thuật
        </h2>
        <div className="lp-community__nav">
          <button type="button" aria-label="Xem nghệ sĩ trước" onClick={() => scroll(-1)}>
            <Icon name="chevronLeft" size={18} />
          </button>
          <button type="button" aria-label="Xem nghệ sĩ tiếp" onClick={() => scroll(1)}>
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
      </div>
      <div className="lp-community__track" ref={trackRef}>
        {artists.map((a, i) => {
          const bg = COMMUNITY_COLORS[i % COMMUNITY_COLORS.length];
          const dark = bg === '#0f6bff' || bg === '#ff6b1a';
          return (
            <Link
              key={a.id}
              to={`/artists/${a.slug}`}
              className="lp-artist"
              style={{ background: bg, color: dark ? '#fff' : '#000' } as CSSProperties}
            >
              <span className="lp-artist__type">{PROFILE_TYPE_LABEL[a.profileType]}</span>
              <Avatar name={a.displayName} url={a.avatarUrl} size={120} />
              <strong>
                {a.displayName}
                {a.isVerified && <Icon name="badgeCheck" size={16} />}
              </strong>
              <span className="lp-artist__loc">{a.location ?? 'Việt Nam'}</span>
              <em>Xem trang nghệ sĩ</em>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
