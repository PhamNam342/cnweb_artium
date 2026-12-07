import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import type { PublicArtwork } from '../artworks/types';
import { Icon } from '../components/Icon';
import { ArtCard } from './ArtCard';
import { ProfileCard } from './ProfileCard';
import { CITIES } from './filters';
import { sellersApi, type SellerCard } from './sellers-api';

interface Data {
  key: string;
  sellers: SellerCard[];
  artworks: PublicArtwork[];
}

/**
 * Tab "Gần bạn" (Figma "nearby artworks, artists, and events"): thanh địa điểm, rồi các khu
 * Tác phẩm / Nghệ sĩ / Sự kiện cuộn ngang. Địa điểm = thành phố trên hồ sơ của nghệ sĩ.
 */
export function NearbyTab({
  city,
  q,
  onCity,
}: {
  city: string;
  q: string;
  onCity: (city: string) => void;
}) {
  const key = `${city}|${q}`;
  const [data, setData] = useState<Data | null>(null);
  const [editing, setEditing] = useState(!city);
  const [draft, setDraft] = useState(city);

  useEffect(() => {
    if (!city) return;
    const ctrl = new AbortController();
    sellersApi
      .list({ location: city, q: q || undefined, pageSize: 12 }, ctrl.signal)
      .then(async (r) => {
        const lists = await Promise.all(
          r.items.slice(0, 6).map((s) =>
            publicApi.list({ sellerId: s.userId, pageSize: 3, sort: 'popular' }, ctrl.signal).then(
              (p) => p.items,
              () => [] as PublicArtwork[],
            ),
          ),
        );
        setData({ key, sellers: r.items, artworks: lists.flat().slice(0, 12) });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setData({ key, sellers: [], artworks: [] });
      });
    return () => ctrl.abort();
  }, [city, q, key]);

  const cur = data?.key === key ? data : null;

  return (
    <div className="nearby">
      <div className="nearby__loc">
        <Icon name="pin" size={18} />
        {editing ? (
          <form
            className="nearby__form"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) {
                onCity(draft.trim());
                setEditing(false);
              }
            }}
          >
            <input
              className="input input--sm"
              placeholder="Nhập thành phố, VD: Hà Nội"
              aria-label="Thành phố"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              list="nearby-cities"
              autoFocus
            />
            <datalist id="nearby-cities">
              {CITIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <button type="submit" className="btn btn--primary btn--sm">
              Xem
            </button>
          </form>
        ) : (
          <button type="button" className="nearby__city" onClick={() => setEditing(true)}>
            {city} <span>· Đổi địa điểm</span>
          </button>
        )}
      </div>

      {!city ? (
        <div className="empty">
          <p className="empty__title">Chọn thành phố để xem nghệ sĩ và tác phẩm gần bạn.</p>
          <div className="nearby__suggest">
            {CITIES.map((c) => (
              <button
                key={c}
                type="button"
                className="f-chip"
                onClick={() => {
                  setDraft(c);
                  onCity(c);
                  setEditing(false);
                }}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <Shelf
            title="Tác phẩm"
            more={`/home?tab=artworks`}
            loading={!cur}
            emptyText="Không có kết quả"
            count={cur?.artworks.length ?? 0}
          >
            {cur?.artworks.map((a) => (
              <div key={a.id} className="shelf__item shelf__item--art">
                <ArtCard a={a} />
              </div>
            ))}
          </Shelf>
          <Shelf
            title="Nghệ sĩ"
            more={`/home?tab=profiles&location=${encodeURIComponent(city)}`}
            loading={!cur}
            emptyText="Không có kết quả"
            count={cur?.sellers.length ?? 0}
          >
            {cur?.sellers.map((s) => (
              <div key={s.id} className="shelf__item shelf__item--profile">
                <ProfileCard s={s} />
              </div>
            ))}
          </Shelf>
          <Shelf
            title="Sự kiện"
            loading={false}
            emptyText="Chưa có sự kiện nào gần bạn"
            count={0}
          />
        </>
      )}
    </div>
  );
}

/** Một khu cuộn ngang có tiêu đề; tiêu đề thành link "Xem tất cả" khi có hơn 10 mục (ghi chú Figma). */
function Shelf({
  title,
  more,
  loading,
  emptyText,
  count,
  children,
}: {
  title: string;
  more?: string;
  loading: boolean;
  emptyText: string;
  count: number;
  children?: ReactNode;
}) {
  return (
    <section className="shelf">
      <h2 className="shelf__title">
        {more && count > 10 ? (
          <Link to={more}>
            {title} <Icon name="chevronRight" size={20} />
          </Link>
        ) : (
          title
        )}
      </h2>
      {loading ? (
        <div className="shelf__row">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="shelf__item shelf__item--art x-card x-card--ghost" />
          ))}
        </div>
      ) : count === 0 ? (
        <p className="shelf__empty">{emptyText}</p>
      ) : (
        <div className="shelf__row">{children}</div>
      )}
    </section>
  );
}
