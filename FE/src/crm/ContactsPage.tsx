import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatDate, vnd } from '../commerce/labels';
import { errorText } from '../events/event-utils';
import { ContactModal, ImportModal } from './ContactModals';
import { crmApi } from './crm-api';
import { CONTACT_STATUS_LABEL, SOURCE_LABEL } from './labels';
import { SegmentModal, SegmentRows } from './SegmentsPanel';
import type {
  Contact,
  ContactSort,
  ContactSource,
  ContactStats,
  ContactStatus,
  Page,
  Segment,
} from './types';
import {
  FilterChip,
  HeadButton,
  PageHead,
  Pager,
  SearchBox,
  SelectedBar,
  SortHead,
  Tabs,
  Tags,
  TextButton,
} from './ui';

const PAGE_SIZE = 20;

/**
 * /studio/contacts — Danh bạ khách. Bố cục theo Figma "Inventory" (tiêu đề + nút ngoài thẻ, tab + ô tìm +
 * Filters trong thẻ) và bảng theo "Guest list" (hàng tiêu đề xám có mũi tên sắp xếp, dòng #fafafa cao 40).
 */
export function ContactsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'segments' ? 'segments' : 'contacts';
  const [segments, setSegments] = useState<Segment[]>([]);
  const [segmentsKey, setSegmentsKey] = useState(0);
  const [totalContacts, setTotalContacts] = useState<number | null>(null);
  const [editing, setEditing] = useState<Contact | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [creatingSegment, setCreatingSegment] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.segments(ctrl.signal).then(setSegments, () => undefined);
    return () => ctrl.abort();
  }, [segmentsKey]);

  const go = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    setParams(p);
  };
  const refresh = () => {
    setReload((r) => r + 1);
    setSegmentsKey((k) => k + 1);
  };

  return (
    <div className="crm-page">
      <PageHead title="Danh bạ khách">
        {tab === 'contacts' ? (
          <>
            <HeadButton icon="upload" onClick={() => setImporting(true)}>
              Nhập CSV
            </HeadButton>
            <HeadButton icon="plusCircle" onClick={() => setEditing('new')}>
              Thêm khách
            </HeadButton>
          </>
        ) : (
          <HeadButton icon="plusCircle" onClick={() => setCreatingSegment(true)}>
            Tạo nhóm
          </HeadButton>
        )}
      </PageHead>

      <section className="crm-card">
        {tab === 'contacts' ? (
          <ContactsTab
            key={`${params.get('segment') ?? ''}-${reload}`}
            segments={segments}
            initialSegment={params.get('segment') ?? ''}
            tabs={(n) => (
              <Tabs
                label="Danh bạ"
                value="contacts"
                tabs={[
                  { id: 'contacts', label: 'Khách', count: n ?? totalContacts ?? undefined },
                  { id: 'segments', label: 'Nhóm khách', count: segments.length },
                ]}
                onChange={(v) => go({ tab: v === 'segments' ? 'segments' : undefined })}
              />
            )}
            onTotal={setTotalContacts}
            onOpen={setEditing}
            onChanged={() => setSegmentsKey((k) => k + 1)}
          />
        ) : (
          <>
            <div className="crm-toolbar">
              <Tabs
                label="Danh bạ"
                value="segments"
                tabs={[
                  { id: 'contacts', label: 'Khách', count: totalContacts ?? undefined },
                  { id: 'segments', label: 'Nhóm khách', count: segments.length },
                ]}
                onChange={(v) => go({ tab: v === 'segments' ? 'segments' : undefined })}
              />
            </div>
            <SegmentRows
              segments={segments}
              onChanged={() => setSegmentsKey((k) => k + 1)}
              onOpen={(id) => go({ segment: id })}
            />
          </>
        )}
      </section>

      {editing && (
        <ContactModal
          contact={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={refresh} />}
      {creatingSegment && (
        <SegmentModal
          segment={null}
          onClose={() => setCreatingSegment(false)}
          onSaved={() => {
            setCreatingSegment(false);
            setSegmentsKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}

type Filters = {
  source: ContactSource | '';
  status: ContactStatus | '';
  tag: string;
  segmentId: string;
};

function ContactsTab({
  segments,
  initialSegment,
  tabs,
  onTotal,
  onOpen,
  onChanged,
}: {
  segments: Segment[];
  initialSegment: string;
  tabs: (total: number | null) => React.ReactNode;
  onTotal: (n: number) => void;
  onOpen: (c: Contact) => void;
  onChanged: () => void;
}) {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({
    source: '',
    status: '',
    tag: '',
    segmentId: initialSegment,
  });
  const [sort, setSort] = useState<ContactSort>('recent');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(Page<Contact> & { stats: ContactStats }) | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reload, setReload] = useState(0);
  const refresh = useCallback(() => setReload((r) => r + 1), []);

  // Gõ tìm kiếm: chờ 300ms rồi mới gọi API
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi
      .contacts(
        {
          q: search,
          source: filters.source || undefined,
          status: filters.status || undefined,
          tag: filters.tag || undefined,
          segmentId: filters.segmentId || undefined,
          sort,
          page,
          pageSize: PAGE_SIZE,
        },
        ctrl.signal,
      )
      .then(
        (res) => {
          setData(res);
          setError(null);
          onTotal(res.stats.total);
        },
        (e: unknown) => {
          if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được danh bạ'));
        },
      );
    return () => ctrl.abort();
  }, [search, filters, sort, page, reload, onTotal]);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.tags(ctrl.signal).then(setTags, () => undefined);
    return () => ctrl.abort();
  }, [reload]);

  const items = data?.items ?? [];
  const allChecked = items.length > 0 && items.every((c) => selected.has(c.id));
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(items.map((c) => c.id)));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const filtered = !!search || activeFilters > 0;
  const currentSegment = segments.find((s) => s.id === filters.segmentId);
  const sortBy = (s: ContactSort) => {
    setSort((cur) => (cur === s ? 'recent' : s));
    setPage(1);
  };

  return (
    <>
      <div className="crm-toolbar">
        {selected.size > 0 ? (
          <BulkActions
            ids={[...selected]}
            segments={segments.filter((s) => s.type === 'static')}
            current={currentSegment?.type === 'static' ? currentSegment : undefined}
            onDone={() => {
              setSelected(new Set());
              refresh();
              onChanged();
            }}
            onClear={() => setSelected(new Set())}
          />
        ) : (
          tabs(data?.stats.total ?? null)
        )}
        <SearchBox value={q} onChange={setQ} placeholder="Tìm theo tên, email, SĐT" />
        <FilterChip active={activeFilters}>
          {(close) => (
            <ContactFilters
              value={filters}
              tags={tags}
              segments={segments}
              onApply={(f) => {
                setFilters(f);
                setPage(1);
                setSelected(new Set());
                close();
              }}
            />
          )}
        </FilterChip>
      </div>

      {currentSegment && (
        <p className="crm-scope">
          Đang xem nhóm <strong>{currentSegment.name}</strong>{' '}
          <button
            type="button"
            className="crm-textbtn crm-textbtn--link"
            onClick={() => setFilters((f) => ({ ...f, segmentId: '' }))}
          >
            Xem tất cả khách
          </button>
        </p>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {!data ? (
        !error && <p className="field__hint crm-pad">Đang tải…</p>
      ) : items.length === 0 ? (
        <div className="ev-empty">
          <p className="ev-empty__title">
            {filtered
              ? currentSegment
                ? `Nhóm "${currentSegment.name}" chưa có khách`
                : 'Không có khách phù hợp'
              : 'Danh bạ còn trống'}
          </p>
          <p className="ev-empty__desc">
            {filtered
              ? 'Thử bỏ bớt bộ lọc.'
              : 'Khách tự được thêm khi mua hàng, thanh toán hóa đơn, đăng ký sự kiện hoặc nhắn tin cho bạn.'}
          </p>
        </div>
      ) : (
        <div className="crm-table crm-table--contacts" role="table" aria-label="Danh bạ">
          <div className="crm-table__head" role="row">
            <span role="columnheader">
              <input
                type="checkbox"
                className="crm-check"
                aria-label="Chọn tất cả trên trang"
                checked={allChecked}
                onChange={toggleAll}
              />
            </span>
            <SortHead label="Tên" active={sort === 'name'} onClick={() => sortBy('name')} />
            <SortHead label="Email" />
            <SortHead label="Nguồn" />
            <SortHead label="Nhãn" />
            <SortHead label="Đơn" className="crm-num" />
            <SortHead
              label="Tổng chi"
              className="crm-num"
              active={sort === 'spent'}
              onClick={() => sortBy('spent')}
            />
            <SortHead
              label="Mua gần nhất"
              active={sort === 'last_order'}
              onClick={() => sortBy('last_order')}
            />
          </div>
          {items.map((c) => (
            <div
              key={c.id}
              className="crm-table__row"
              role="row"
              data-selected={selected.has(c.id) || undefined}
            >
              <span role="cell">
                <input
                  type="checkbox"
                  className="crm-check"
                  aria-label={`Chọn ${c.fullName ?? c.email}`}
                  checked={selected.has(c.id)}
                  onChange={() => toggle(c.id)}
                />
              </span>
              <span role="cell" className="crm-cell-name">
                <button type="button" className="crm-name" onClick={() => onOpen(c)}>
                  {c.fullName ?? '—'}
                </button>
                {c.status !== 'active' && (
                  <span className="crm-muted-note">{CONTACT_STATUS_LABEL[c.status]}</span>
                )}
              </span>
              <span role="cell" className="crm-ellipsis">
                {c.email}
              </span>
              <span role="cell">{SOURCE_LABEL[c.source]}</span>
              <span role="cell">
                <Tags tags={c.tags} />
              </span>
              <span role="cell" className="crm-num">
                {c.totalOrders}
              </span>
              <span role="cell" className="crm-num">
                {c.totalSpent ? vnd(c.totalSpent) : '—'}
              </span>
              <span role="cell">{c.lastOrderAt ? formatDate(c.lastOrderAt) : '—'}</span>
            </div>
          ))}
        </div>
      )}
      {data && (
        <Pager
          page={page}
          pageSize={PAGE_SIZE}
          total={data.total}
          onPage={(p) => {
            setPage(p);
            setSelected(new Set());
          }}
        />
      )}
    </>
  );
}

/** Bảng lọc trong nút "Bộ lọc": nguồn, trạng thái, nhãn, nhóm. Áp dụng khi bấm nút. */
function ContactFilters({
  value,
  tags,
  segments,
  onApply,
}: {
  value: Filters;
  tags: string[];
  segments: Segment[];
  onApply: (f: Filters) => void;
}) {
  const [f, setF] = useState(value);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <form
      className="crm-filter__form"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(f);
      }}
    >
      <label className="crm-filter__row">
        <span>Nguồn</span>
        <select
          className="ev-input"
          value={f.source}
          onChange={(e) => set('source', e.target.value as ContactSource | '')}
        >
          <option value="">Tất cả</option>
          {(Object.entries(SOURCE_LABEL) as [ContactSource, string][]).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="crm-filter__row">
        <span>Trạng thái</span>
        <select
          className="ev-input"
          value={f.status}
          onChange={(e) => set('status', e.target.value as ContactStatus | '')}
        >
          <option value="">Tất cả</option>
          {(Object.entries(CONTACT_STATUS_LABEL) as [ContactStatus, string][]).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="crm-filter__row">
        <span>Nhãn</span>
        <select className="ev-input" value={f.tag} onChange={(e) => set('tag', e.target.value)}>
          <option value="">Tất cả</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label className="crm-filter__row">
        <span>Nhóm khách</span>
        <select
          className="ev-input"
          value={f.segmentId}
          onChange={(e) => set('segmentId', e.target.value)}
        >
          <option value="">Tất cả</option>
          {segments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <div className="crm-filter__foot">
        <button
          type="button"
          className="crm-textbtn crm-textbtn--muted"
          onClick={() => onApply({ source: '', status: '', tag: '', segmentId: '' })}
        >
          Xóa bộ lọc
        </button>
        <button type="submit" className="ev-btn ev-btn--primary">
          Áp dụng
        </button>
      </div>
    </form>
  );
}

/** Thao tác hàng loạt (Figma: "・ 8 selected" + "Edit selected / Delete selected"). */
function BulkActions({
  ids,
  segments,
  current,
  onDone,
  onClear,
}: {
  ids: string[];
  segments: Segment[];
  /** Đang xem một nhóm tĩnh => cho bỏ khách khỏi nhóm. */
  current?: Segment;
  onDone: () => void;
  onClear: () => void;
}) {
  const [mode, setMode] = useState<'add_tag' | 'remove_tag' | 'segment' | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setMode(null);
      setValue('');
      onDone();
    } catch (e) {
      setError(errorText(e, 'Không thực hiện được'));
    } finally {
      setBusy(false);
    }
  }

  const apply = () => {
    const v = value.trim();
    if (!v || !mode) return;
    void run(() =>
      mode === 'segment' ? crmApi.addMembers(v, ids) : crmApi.bulk(ids, mode, v.toLowerCase()),
    );
  };

  return (
    <SelectedBar count={ids.length} onClear={onClear}>
      {mode === null ? (
        <>
          <TextButton icon="tag" onClick={() => setMode('add_tag')}>
            Gắn nhãn
          </TextButton>
          <TextButton icon="close" onClick={() => setMode('remove_tag')}>
            Gỡ nhãn
          </TextButton>
          {segments.length > 0 && (
            <TextButton icon="userGroup" onClick={() => setMode('segment')}>
              Thêm vào nhóm
            </TextButton>
          )}
          {current && (
            <TextButton
              icon="arrowLeft"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  for (const id of ids) await crmApi.removeMember(current.id, id);
                })
              }
            >
              Bỏ khỏi "{current.name}"
            </TextButton>
          )}
          <TextButton
            icon="trash"
            danger
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Xóa ${ids.length} khách khỏi danh bạ? Không hoàn tác được.`))
                void run(() => crmApi.bulk(ids, 'delete'));
            }}
          >
            Xóa đã chọn
          </TextButton>
        </>
      ) : (
        <form
          className="crm-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          {mode === 'segment' ? (
            <select
              className="ev-input crm-inline-form__input"
              aria-label="Chọn nhóm"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            >
              <option value="">Chọn nhóm…</option>
              {segments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="ev-input crm-inline-form__input"
              aria-label="Nhãn"
              placeholder={mode === 'add_tag' ? 'Nhãn cần gắn, VD: vip' : 'Nhãn cần gỡ'}
              maxLength={50}
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
          <button type="submit" className="ev-btn ev-btn--primary" disabled={busy || !value.trim()}>
            {busy ? 'Đang lưu…' : 'Áp dụng'}
          </button>
          <button
            type="button"
            className="crm-textbtn crm-textbtn--muted"
            onClick={() => setMode(null)}
          >
            Quay lại
          </button>
        </form>
      )}
      {error && <span className="crm-error-text">{error}</span>}
    </SelectedBar>
  );
}
