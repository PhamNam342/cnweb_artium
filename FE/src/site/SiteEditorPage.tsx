import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { artworksApi } from '../artworks/artworks-api';
import type { Artwork } from '../artworks/types';
import { Icon } from '../components/Icon';
import { Field } from '../crm/ui';
import { ApiError } from '../lib/api';
import { siteApi, siteUrl, type MySite, type SiteSettings, type SiteTemplate } from './site-api';

const TEMPLATES: { id: SiteTemplate; label: string; desc: string }[] = [
  { id: 'classic', label: 'Cổ điển', desc: 'Nền trắng, ảnh lớn đầu trang, chữ có chân' },
  { id: 'gallery', label: 'Phòng tranh', desc: 'Lưới tác phẩm dày, tối giản như phòng triển lãm' },
  { id: 'dark', label: 'Tối', desc: 'Nền đen làm nổi màu tác phẩm' },
];
const ACCENTS = ['#0f6bff', '#e4572e', '#2a9d8f', '#8e44ad', '#c9a227', '#191414'];
const MAX_FEATURED = 12;

const toSettings = (s: MySite): SiteSettings => ({
  isPublished: s.isPublished,
  template: s.template,
  accentColor: s.accentColor,
  headline: s.headline,
  about: s.about,
  heroArtworkId: s.heroArtworkId,
  featuredArtworkIds: s.featuredArtworkIds,
  showPrices: s.showPrices,
  newsletterEnabled: s.newsletterEnabled,
  newsletterTitle: s.newsletterTitle,
  contactEmail: s.contactEmail,
});

/**
 * /studio/site — trang portfolio riêng (Figma landing "Portfolio": trang chuyên nghiệp, bày tác phẩm đang
 * bán, thu người đăng ký bản tin). Người đăng ký vào Danh bạ khách với nhãn "bản tin".
 */
export function SiteEditorPage() {
  const [site, setSite] = useState<MySite | null>(null);
  const [form, setForm] = useState<SiteSettings | null>(null);
  const [mine, setMine] = useState<Artwork[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    siteApi.mine(ctrl.signal).then(
      (s) => {
        setSite(s);
        setForm(toSettings(s));
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được trang portfolio');
      },
    );
    artworksApi.listMine({ status: 'all', pageSize: 50 }, ctrl.signal).then(
      (r) => setMine(r.items.filter((a) => a.status === 'published' || a.status === 'sold_out')),
      () => setMine([]),
    );
    return () => ctrl.abort();
  }, []);

  if (!form || !site) {
    return error ? (
      <p className="alert alert--error" role="alert">
        {error}
      </p>
    ) : (
      <p className="field__hint">Đang tải…</p>
    );
  }

  const set = <K extends keyof SiteSettings>(k: K, v: SiteSettings[K]) => {
    setSaved(false);
    setForm((f) => (f ? { ...f, [k]: v } : f));
  };
  const toggleFeatured = (id: string) => {
    const cur = form.featuredArtworkIds;
    if (cur.includes(id))
      set(
        'featuredArtworkIds',
        cur.filter((x) => x !== id),
      );
    else if (cur.length < MAX_FEATURED) set('featuredArtworkIds', [...cur, id]);
  };

  async function save(publish?: boolean) {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const res = await siteApi.save({
        ...form,
        isPublished: publish ?? form.isPublished,
      });
      setSite(res);
      setForm(toSettings(res));
      setSaved(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không lưu được');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!site?.slug) return;
    try {
      await navigator.clipboard.writeText(siteUrl(site.slug));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="site-editor">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Trang portfolio</h1>
          <p className="page-head__desc">
            Trang riêng để giới thiệu bạn, bày tác phẩm đang bán và thu người đăng ký nhận bản tin.
          </p>
        </div>
        <div className="site-editor__actions">
          {site.isPublished && site.slug && (
            <a
              href={`/site/${site.slug}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn--outline"
            >
              <Icon name="eye" size={16} /> Xem trang
            </a>
          )}
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
          </button>
        </div>
      </header>

      <section className="crm-card site-editor__status" aria-label="Trạng thái">
        <div>
          <strong>{site.isPublished ? 'Đang xuất bản' : 'Chưa xuất bản'}</strong>
          {site.slug ? (
            <span className="site-editor__url">{siteUrl(site.slug)}</span>
          ) : (
            <span className="ev-muted">
              Cần tạo hồ sơ nghệ sĩ (có đường dẫn trang) trước. <Link to="/profile">Mở hồ sơ</Link>
            </span>
          )}
        </div>
        <div className="site-editor__status-actions">
          {site.slug && site.isPublished && (
            <button type="button" className="btn btn--outline btn--sm" onClick={() => void copy()}>
              <Icon name={copied ? 'check' : 'link'} size={16} />
              {copied ? 'Đã sao chép' : 'Sao chép link'}
            </button>
          )}
          <button
            type="button"
            className={site.isPublished ? 'btn btn--outline btn--sm' : 'btn btn--primary btn--sm'}
            disabled={busy || !site.slug}
            onClick={() => void save(!site.isPublished)}
          >
            {site.isPublished ? 'Ngừng xuất bản' : 'Lưu & xuất bản'}
          </button>
        </div>
        <p className="site-editor__subs">
          <Icon name="envelope" size={16} /> {site.subscribers.toLocaleString('vi-VN')} người đăng
          ký bản tin · <Link to="/studio/contacts">xem trong Danh bạ khách</Link>
        </p>
      </section>

      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {saved && (
        <p className="alert alert--success" role="status">
          Đã lưu.
        </p>
      )}

      <div className="site-editor__grid">
        <section className="crm-card site-editor__card">
          <h2 className="summary__title">Giao diện</h2>
          <div className="site-templates" role="radiogroup" aria-label="Mẫu trang">
            {TEMPLATES.map((t) => (
              <label key={t.id} className="site-template" data-template={t.id}>
                <input
                  type="radio"
                  name="template"
                  checked={form.template === t.id}
                  onChange={() => set('template', t.id)}
                />
                <span className="site-template__thumb" aria-hidden="true">
                  <i style={{ background: form.accentColor }} />
                  <b />
                  <b />
                  <b />
                </span>
                <strong>{t.label}</strong>
                <small>{t.desc}</small>
              </label>
            ))}
          </div>
          <Field label="Màu nhấn" htmlFor="site-accent">
            <div className="site-accents">
              {ACCENTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="site-accent"
                  style={{ background: c }}
                  aria-label={`Màu ${c}`}
                  aria-pressed={form.accentColor === c}
                  onClick={() => set('accentColor', c)}
                />
              ))}
              <input
                id="site-accent"
                type="color"
                className="site-accent site-accent--custom"
                value={form.accentColor}
                aria-label="Chọn màu khác"
                onChange={(e) => set('accentColor', e.target.value)}
              />
            </div>
          </Field>
        </section>

        <section className="crm-card site-editor__card">
          <h2 className="summary__title">Nội dung</h2>
          <Field label="Dòng giới thiệu ngắn" htmlFor="site-headline" hint="Hiện lớn ở đầu trang">
            <input
              id="site-headline"
              className="ev-input ev-input--pill"
              maxLength={160}
              placeholder="VD: Tranh sơn mài và lụa về phố cổ Hà Nội"
              value={form.headline ?? ''}
              onChange={(e) => set('headline', e.target.value)}
            />
          </Field>
          <Field
            label="Về tôi"
            htmlFor="site-about"
            hint="Bỏ trống thì dùng phần giới thiệu trong hồ sơ"
          >
            <textarea
              id="site-about"
              className="ev-input ev-input--area"
              rows={5}
              maxLength={5000}
              value={form.about ?? ''}
              onChange={(e) => set('about', e.target.value)}
            />
          </Field>
          <Field
            label="Email liên hệ"
            htmlFor="site-email"
            hint="Hiện ở cuối trang (không bắt buộc)"
          >
            <input
              id="site-email"
              type="email"
              className="ev-input ev-input--pill"
              maxLength={320}
              value={form.contactEmail ?? ''}
              onChange={(e) => set('contactEmail', e.target.value)}
            />
          </Field>
          <label className="ev-check">
            <input
              type="checkbox"
              checked={form.showPrices}
              onChange={(e) => set('showPrices', e.target.checked)}
            />
            Hiện giá tác phẩm
          </label>
        </section>
      </div>

      <section className="crm-card site-editor__card">
        <h2 className="summary__title">Tác phẩm</h2>
        <Field
          label="Ảnh đầu trang"
          htmlFor="site-hero"
          hint="Một tác phẩm làm ảnh bìa; bỏ trống thì dùng tác phẩm nổi bật đầu tiên"
        >
          <select
            id="site-hero"
            className="ev-input ev-input--pill"
            value={form.heroArtworkId ?? ''}
            onChange={(e) => set('heroArtworkId', e.target.value || null)}
          >
            <option value="">— Tự chọn —</option>
            {(mine ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={`Tác phẩm nổi bật (${form.featuredArtworkIds.length}/${MAX_FEATURED})`}
          hint="Hiện theo thứ tự bạn chọn. Bên dưới trang luôn có toàn bộ tác phẩm đang công khai."
        >
          {!mine ? (
            <p className="field__hint">Đang tải…</p>
          ) : mine.length === 0 ? (
            <p className="field__hint">
              Bạn chưa có tác phẩm công khai. <Link to="/studio/artworks/new">Đăng tác phẩm</Link>
            </p>
          ) : (
            <ul className="art-picker">
              {mine.map((a) => {
                const idx = form.featuredArtworkIds.indexOf(a.id);
                const sel = idx >= 0;
                return (
                  <li key={a.id} className="art-picker__item" data-selected={sel || undefined}>
                    <button
                      type="button"
                      className="art-picker__pick"
                      aria-pressed={sel}
                      aria-label={`${sel ? 'Bỏ chọn' : 'Chọn'} ${a.title}`}
                      disabled={!sel && form.featuredArtworkIds.length >= MAX_FEATURED}
                      onClick={() => toggleFeatured(a.id)}
                    >
                      {a.coverImage ? <img src={a.coverImage.thumbUrl} alt="" /> : <span />}
                      {sel && <span className="art-picker__order">{idx + 1}</span>}
                    </button>
                    <span className="art-picker__title">{a.title}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Field>
      </section>

      <section className="crm-card site-editor__card">
        <h2 className="summary__title">Bản tin</h2>
        <label className="ev-check">
          <input
            type="checkbox"
            checked={form.newsletterEnabled}
            onChange={(e) => set('newsletterEnabled', e.target.checked)}
          />
          Cho khách đăng ký nhận bản tin (vào Danh bạ khách, gửi bằng Email marketing)
        </label>
        {form.newsletterEnabled && (
          <Field label="Lời mời đăng ký" htmlFor="site-nl">
            <input
              id="site-nl"
              className="ev-input ev-input--pill"
              maxLength={120}
              placeholder="Nhận tin khi có tác phẩm và triển lãm mới"
              value={form.newsletterTitle ?? ''}
              onChange={(e) => set('newsletterTitle', e.target.value)}
            />
          </Field>
        )}
      </section>
    </div>
  );
}
