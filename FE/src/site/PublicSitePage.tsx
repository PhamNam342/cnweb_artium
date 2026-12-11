import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import type { PublicArtwork } from '../artworks/types';
import { vnd } from '../commerce/labels';
import { Avatar } from '../components/Avatar';
import { PROFILE_TYPE_LABEL, sellersApi, type SellerProfile } from '../discover/sellers-api';
import { ApiError } from '../lib/api';
import { siteApi, type PublicSite, type SiteArtwork } from './site-api';

const SOCIAL_LABEL: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  website: 'Website',
};

interface Card {
  id: string;
  title: string;
  image: string | null;
  price: number | null;
  sold: boolean;
}

const fromSite = (a: SiteArtwork): Card => ({
  id: a.id,
  title: a.title,
  image: a.coverImageUrl,
  price: a.price,
  sold: a.status === 'sold_out',
});

/**
 * /site/:slug — trang portfolio công khai của nghệ sĩ (không có khung Artium): ảnh bìa + giới thiệu,
 * tác phẩm nổi bật, toàn bộ tác phẩm, về nghệ sĩ, đăng ký nhận bản tin, liên hệ.
 * Mẫu (classic / gallery / dark) và màu nhấn do nghệ sĩ chọn ở /studio/site.
 */
export function PublicSitePage() {
  const { slug = '' } = useParams();
  const [site, setSite] = useState<PublicSite | null>(null);
  const [profile, setProfile] = useState<SellerProfile | null>(null);
  const [works, setWorks] = useState<PublicArtwork[]>([]);
  const [missing, setMissing] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    siteApi.get(slug, ctrl.signal).then(
      (s) => {
        setSite(s);
        document.title = `${s.name} — Portfolio`;
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setMissing(e instanceof ApiError ? e.message : 'Không tải được trang');
      },
    );
    sellersApi.get(slug, ctrl.signal).then(setProfile, () => undefined);
    publicApi.list({ sellerSlug: slug, sort: 'newest', pageSize: 24 }, ctrl.signal).then(
      (r) => setWorks(r.items),
      () => undefined,
    );
    return () => ctrl.abort();
  }, [slug]);

  if (missing) {
    return (
      <div className="empty" style={{ minHeight: '60vh' }}>
        <p className="empty__title">{missing}</p>
        <Link to="/home" className="btn btn--outline">
          Về Artium
        </Link>
      </div>
    );
  }
  if (!site) {
    return (
      <div className="page-center" style={{ minHeight: '60vh' }} role="status">
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }

  const featured = site.featured.map(fromSite);
  const hero = site.hero ? fromSite(site.hero) : (featured[0] ?? null);
  const featuredIds = new Set(featured.map((f) => f.id));
  const rest: Card[] = works
    .filter((w) => !featuredIds.has(w.id))
    .map((w) => ({
      id: w.id,
      title: w.title,
      image: w.coverImage?.url ?? null,
      price: site.showPrices ? w.price : null,
      sold: w.status === 'sold_out',
    }));
  const about = site.about || profile?.bio || null;
  const links = profile
    ? [
        ...Object.entries(profile.socialLinks ?? {})
          .filter(([, url]) => url)
          .map(([k, url]) => ({ title: SOCIAL_LABEL[k] ?? k, url: url as string })),
        ...profile.websites.map((w) => ({ title: w.title, url: w.url })),
      ]
    : [];

  return (
    <div
      className="psite"
      data-template={site.template}
      style={{ '--psite-accent': site.accentColor } as CSSProperties}
    >
      <header className="psite__bar">
        <a href="#top" className="psite__brand">
          {site.name}
        </a>
        <nav aria-label="Mục trang">
          {featured.length + rest.length > 0 && <a href="#works">Tác phẩm</a>}
          <a href="#about">Giới thiệu</a>
          {site.newsletter.enabled && <a href="#newsletter">Bản tin</a>}
        </nav>
      </header>

      <section id="top" className="psite__hero">
        <div className="psite__hero-text">
          <p className="psite__kicker">
            {profile ? PROFILE_TYPE_LABEL[profile.profileType] : 'Nghệ sĩ'}
            {profile?.location ? ` · ${profile.location}` : ''}
          </p>
          <h1 className="psite__name">{site.name}</h1>
          {site.headline && <p className="psite__headline">{site.headline}</p>}
          <div className="psite__cta">
            {(featured.length > 0 || rest.length > 0) && (
              <a href="#works" className="psite__btn">
                Xem tác phẩm
              </a>
            )}
            {site.newsletter.enabled && (
              <a href="#newsletter" className="psite__btn psite__btn--ghost">
                Nhận bản tin
              </a>
            )}
          </div>
        </div>
        {hero?.image && (
          <Link to={`/artworks/${hero.id}`} className="psite__hero-art">
            <img src={hero.image} alt={hero.title} />
            <span>{hero.title}</span>
          </Link>
        )}
      </section>

      {featured.length > 0 && (
        <section id="works" className="psite__section">
          <h2 className="psite__h2">Tác phẩm nổi bật</h2>
          <Grid cards={featured} />
        </section>
      )}
      {rest.length > 0 && (
        <section id={featured.length ? 'all-works' : 'works'} className="psite__section">
          <h2 className="psite__h2">{featured.length ? 'Tác phẩm khác' : 'Tác phẩm'}</h2>
          <Grid cards={rest} />
        </section>
      )}

      <section id="about" className="psite__section psite__about">
        {profile && (
          <div className="psite__avatar">
            <Avatar name={site.name} url={profile.avatarUrl} size={160} />
          </div>
        )}
        <div>
          <h2 className="psite__h2">Về {site.name}</h2>
          <p className="psite__about-text">{about ?? 'Nghệ sĩ chưa viết giới thiệu.'}</p>
          {links.length > 0 && (
            <ul className="psite__links">
              {links.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noreferrer noopener">
                    {l.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {site.newsletter.enabled && <Newsletter slug={site.slug} title={site.newsletter.title} />}

      <footer className="psite__footer">
        {site.contactEmail && (
          <p>
            Liên hệ: <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>
          </p>
        )}
        <p>
          <Link to={`/artists/${site.slug}`}>Trang {site.name} trên Artium</Link> · Tạo bằng{' '}
          <Link to="/">Artium</Link>
        </p>
      </footer>
    </div>
  );
}

function Grid({ cards }: { cards: Card[] }) {
  return (
    <ul className="psite__grid">
      {cards.map((c) => (
        <li key={c.id}>
          <Link to={`/artworks/${c.id}`} className="psite__card">
            <span className="psite__frame">
              {c.image ? <img src={c.image} alt="" loading="lazy" /> : <span aria-hidden="true" />}
            </span>
            <span className="psite__card-title">{c.title}</span>
            <span className="psite__card-meta">
              {c.sold ? 'Đã bán' : c.price !== null ? vnd(c.price) : 'Liên hệ'}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Newsletter({ slug, title }: { slug: string; title: string | null }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState('busy');
    setError(null);
    try {
      await siteApi.subscribe(slug, {
        email: email.trim(),
        fullName: name.trim() || undefined,
        website: trap || undefined,
      });
      setState('done');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không đăng ký được, thử lại sau');
      setState('idle');
    }
  }

  return (
    <section id="newsletter" className="psite__section psite__newsletter">
      <h2 className="psite__h2">{title || 'Nhận tin khi có tác phẩm và triển lãm mới'}</h2>
      {state === 'done' ? (
        <p className="psite__thanks" role="status">
          Cảm ơn bạn! Bạn sẽ nhận được bản tin qua email. Có thể hủy nhận bất cứ lúc nào bằng link
          trong thư.
        </p>
      ) : (
        <form className="psite__form" onSubmit={(e) => void submit(e)}>
          <input
            className="psite__input"
            aria-label="Tên của bạn"
            placeholder="Tên (không bắt buộc)"
            maxLength={255}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className="psite__input"
            type="email"
            required
            aria-label="Email"
            placeholder="Email của bạn"
            maxLength={320}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="psite__trap"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            name="website"
            value={trap}
            onChange={(e) => setTrap(e.target.value)}
          />
          <button type="submit" className="psite__btn" disabled={state === 'busy'}>
            {state === 'busy' ? 'Đang gửi…' : 'Đăng ký'}
          </button>
        </form>
      )}
      {error && (
        <p className="psite__error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
