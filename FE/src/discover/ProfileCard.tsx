import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import type { PublicArtwork } from '../artworks/types';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { PROFILE_TYPE_LABEL, type SellerCard } from './sellers-api';

/**
 * Thẻ nghệ sĩ (Figma tab "Profiles"): avatar, nút xem hồ sơ, tên + dấu xác minh, loại hồ sơ,
 * (bấm ảnh / tên / nút đều vào trang nghệ sĩ /artists/:slug)
 * địa điểm, số tác phẩm; bên dưới là 1 ảnh lớn + 4 ảnh nhỏ, ô cuối "+ Xem thêm".
 */
export function ProfileCard({ s }: { s: SellerCard }) {
  const [works, setWorks] = useState<{ items: PublicArtwork[]; total: number } | null>(null);
  const href = `/artists/${encodeURIComponent(s.slug)}`;

  useEffect(() => {
    const ctrl = new AbortController(); // Abortcontroller để hủy request khi unmount / seller thay đổi
    publicApi
      .list({ sellerId: s.userId, pageSize: 5, sort: 'popular' }, ctrl.signal)
      .then((r) => setWorks({ items: r.items, total: r.total }))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [s.userId]);

  const imgs = works?.items ?? [];
  const tile = (i: number) => {
    const a = imgs[i];
    const last = i === 4 && (works?.total ?? 0) > 5;
    return (
      <Link
        key={i}
        to={last || !a ? href : `/artworks/${a.id}`}
        className={`p-card__tile${i === 0 ? ' p-card__tile--big' : ''}`}
        aria-label={a ? a.title : `Tác phẩm của ${s.displayName}`}
        tabIndex={a ? undefined : -1}
      >
        {a?.coverImage && <img src={a.coverImage.thumbUrl} alt="" loading="lazy" />}
        {last && <span className="p-card__more">+ Xem thêm</span>}
      </Link>
    );
  };

  return (
    <article className="p-card">
      <div className="p-card__head">
        <Link to={href} aria-label={`Hồ sơ ${s.displayName}`} tabIndex={-1}>
          <Avatar name={s.displayName} url={s.avatarUrl} size={56} />
        </Link>
        <Link to={href} className="p-card__follow">
          <Icon name="user" size={16} />
          Xem hồ sơ
        </Link>
      </div>
      <h3 className="p-card__name">
        <Link to={href}>{s.displayName}</Link>
        {s.isVerified && (
          <span className="x-verified" title="Đã xác minh" aria-label="đã xác minh" />
        )}
      </h3>
      <p className="p-card__role">{PROFILE_TYPE_LABEL[s.profileType]}</p>
      <p className="p-card__meta">
        {s.location && (
          <span>
            <Icon name="pin" size={13} /> {s.location}
          </span>
        )}
        <span>
          <Icon name="tag" size={13} /> {works ? `${works.total} tác phẩm` : '…'}
        </span>
      </p>
      <div className="p-card__gallery">{[0, 1, 2, 3, 4].map(tile)}</div>
    </article>
  );
}
