import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import type { PublicArtwork, Tag } from '../artworks/types';

const CATEGORY_TEXT: Record<Tag['category'], string> = {
  medium: 'Tuyển chọn tác phẩm chất liệu',
  style: 'Những tác phẩm mang phong cách',
  subject: 'Góc nhìn của các nghệ sĩ về chủ đề',
  other: 'Bộ sưu tập',
};

/**
 * Tab "Cảm hứng" (Figma "Get Inspired"): lưới bộ sưu tập, mỗi thẻ là cụm ảnh 1 lớn + 2 nhỏ,
 * tên, mô tả, số tác phẩm. Bộ sưu tập dựng từ tag hệ thống; bộ chưa có tác phẩm thì ẩn.
 */
export function InspiredTab({ tags }: { tags: Tag[] }) {
  if (tags.length === 0) {
    return (
      <div className="inspire-grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="inspire inspire--ghost" />
        ))}
      </div>
    );
  }
  return (
    <div className="inspire-grid">
      {tags.map((t) => (
        <Collection key={t.id} tag={t} />
      ))}
    </div>
  );
}

function Collection({ tag }: { tag: Tag }) {
  const [data, setData] = useState<{ items: PublicArtwork[]; total: number } | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    publicApi
      .list({ tags: [tag.slug], pageSize: 3, sort: 'popular' }, ctrl.signal)
      .then((r) => setData({ items: r.items, total: r.total }))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [tag.slug]);

  if (data && data.total === 0) return null;
  // Đã tải: chỉ giữ ô có ảnh để không còn ô xám trống khi bộ sưu tập ít tác phẩm
  const loaded = data?.items.flatMap((a) => (a.coverImage ? [a.coverImage.thumbUrl] : []));
  const covers: (string | null)[] | null =
    loaded && loaded.length > 0 ? loaded.slice(0, 3) : loaded ? [null] : null;
  const href = `/home?tab=artworks&${tag.category === 'other' ? 'medium' : tag.category}=${tag.slug}`;
  return (
    <Link to={href} className="inspire" aria-busy={!data || undefined}>
      <span className="inspire__mosaic" data-count={covers ? covers.length : undefined}>
        {(covers ?? [null, null, null]).map((url, i) => (
          <span key={i} className={`inspire__img inspire__img--${i}`}>
            {url && <img src={url} alt="" loading="lazy" />}
          </span>
        ))}
      </span>
      <span className="inspire__title">{tag.name}</span>
      <span className="inspire__desc">
        {CATEGORY_TEXT[tag.category]} {tag.name.toLowerCase()}.
      </span>
      <span className="inspire__meta">{data ? `${data.total} tác phẩm` : '…'}</span>
    </Link>
  );
}
