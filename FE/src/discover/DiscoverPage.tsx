import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { publicApi } from '../artworks/artworks-api';
import type { Tag } from '../artworks/types';
import { useAuth } from '../auth/auth-context';
import { Icon } from '../components/Icon';
import { ArtworkFeed } from './ArtworkFeed';
import {
  artworkGroups,
  artworkQuery,
  PROFILE_GROUPS,
  TABS,
  tabOf,
  type DiscoverTab,
} from './filters';
import { FilterPopover } from './FilterPopover';
import { InspiredTab } from './InspiredTab';
import { NearbyTab } from './NearbyTab';
import { ProfilesFeed } from './ProfilesFeed';

/**
 * Trang Khám phá theo Figma "Discover page": hàng tab dạng pill ở đầu, bên phải là ô tìm kiếm
 * (placeholder đổi theo tab) và nút Bộ lọc mở popover. Mọi trạng thái nằm trên URL
 * (?tab=&q=&price=&...) để chia sẻ / quay lại được.
 */
export function DiscoverPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get('tab'));
  const q = params.get('q') ?? '';
  const [draft, setDraft] = useState({ tab: tab.id, q });
  const [tags, setTags] = useState<Tag[]>([]);

  useEffect(() => {
    publicApi.systemTags().then(setTags, () => setTags([]));
  }, []);

  // Ô tìm kiếm theo URL khi đổi tab / quay lại trang
  const search = draft.tab === tab.id ? draft.q : q;

  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p);
  };

  const switchTab = (id: DiscoverTab) => {
    setDraft({ tab: id, q: '' });
    setParams(id === 'top' ? {} : { tab: id });
  };

  const groups = useMemo(
    () =>
      tab.filters === 'artworks'
        ? artworkGroups(tags)
        : tab.filters === 'profiles'
          ? PROFILE_GROUPS
          : [],
    [tab.filters, tags],
  );

  // Hiện lựa chọn sắp xếp mặc định trong popover
  const shown = useMemo(() => {
    const p = new URLSearchParams(params);
    if (tab.filters === 'artworks' && !p.get('sort'))
      p.set('sort', tab.id === 'top' ? 'popular' : 'newest');
    return p;
  }, [params, tab]);

  const clearAll = () => {
    const p = new URLSearchParams();
    if (tab.id !== 'top') p.set('tab', tab.id);
    if (q) p.set('q', q);
    setParams(p);
  };

  const seller = params.get('seller');
  const clearSearch = (
    <button
      type="button"
      className="btn btn--outline"
      onClick={() => {
        setDraft({ tab: tab.id, q: '' });
        setParams(tab.id === 'top' ? {} : { tab: tab.id });
      }}
    >
      Xóa tìm kiếm và bộ lọc
    </button>
  );

  return (
    <div className="explore">
      <div className="explore__bar">
        <nav className="explore__tabs" role="tablist" aria-label="Nội dung khám phá">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              className="x-tab"
              aria-selected={t.id === tab.id}
              onClick={() => switchTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        {(tab.search || tab.filters) && (
          <div className="explore__tools">
            {tab.search && (
              <form
                className="x-search"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  set({ q: search.trim() || null });
                }}
              >
                <Icon name="search" size={22} />
                <input
                  type="search"
                  placeholder={tab.search}
                  aria-label={tab.search}
                  value={search}
                  onChange={(e) => setDraft({ tab: tab.id, q: e.target.value })}
                />
              </form>
            )}
            {tab.filters && (
              <FilterPopover
                groups={groups}
                params={shown}
                onChange={(k, v) => set({ [k]: v })}
                onClearAll={clearAll}
              />
            )}
          </div>
        )}
      </div>

      {(q || seller) && (
        <div className="explore__context">
          {q && (
            <span className="x-pill">
              Kết quả cho “{q}”
              <button
                type="button"
                aria-label="Bỏ tìm kiếm"
                onClick={() => {
                  setDraft({ tab: tab.id, q: '' });
                  set({ q: null });
                }}
              >
                <Icon name="close" size={14} />
              </button>
            </span>
          )}
          {seller && (
            <span className="x-pill">
              Nghệ sĩ: {seller}
              <button
                type="button"
                aria-label="Bỏ lọc nghệ sĩ"
                onClick={() => set({ seller: null })}
              >
                <Icon name="close" size={14} />
              </button>
            </span>
          )}
        </div>
      )}

      <div className="explore__content" role="tabpanel" aria-label={tab.label}>
        {(tab.id === 'top' || tab.id === 'artworks') && (
          <ArtworkFeed
            query={artworkQuery(params, tab.id)}
            empty={
              <div className="empty">
                <p className="empty__title">Không có tác phẩm nào khớp tìm kiếm / bộ lọc.</p>
                {clearSearch}
              </div>
            }
          />
        )}
        {tab.id === 'profiles' && (
          <ProfilesFeed
            query={{
              q: q || undefined,
              location: params.get('location') || undefined,
              profileType: params.get('ptype') || undefined,
            }}
            empty={
              <div className="empty">
                <p className="empty__title">Không tìm thấy nghệ sĩ nào.</p>
                {clearSearch}
              </div>
            }
          />
        )}
        {tab.id === 'nearby' && (
          <NearbyTab
            city={params.get('near') ?? user?.city ?? ''}
            q={q}
            onCity={(c) => set({ near: c })}
          />
        )}
        {tab.id === 'inspired' && <InspiredTab tags={tags} />}
        {tab.id === 'moments' && (
          <ComingSoon
            icon="moment"
            title="Chưa có moment công khai"
            text="Moments là video, ảnh ngắn nghệ sĩ chia sẻ về quá trình sáng tác. Feed moments của mọi người sẽ hiện ở đây."
            action={
              <Link to="/moments" className="btn btn--primary">
                Moments của tôi
              </Link>
            }
          />
        )}
        {tab.id === 'events' && (
          <ComingSoon
            icon="calendar"
            title="Sự kiện sắp ra mắt"
            text="Triển lãm, buổi gặp nghệ sĩ và workshop sắp và đang diễn ra sẽ được liệt kê ở đây."
          />
        )}
      </div>
    </div>
  );
}

function ComingSoon({
  icon,
  title,
  text,
  action,
}: {
  icon: 'moment' | 'calendar';
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty explore__soon">
      <span className="explore__soon-icon">
        <Icon name={icon} size={28} />
      </span>
      <p className="empty__title">{title}</p>
      <p className="field__hint" style={{ maxWidth: 440 }}>
        {text}
      </p>
      {action}
    </div>
  );
}
