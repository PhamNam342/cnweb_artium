import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDate } from '../commerce/labels';
import { Avatar } from '../components/Avatar';
import { Badge, Pager, SearchBox, Tabs } from '../crm/ui';
import { ApiError } from '../lib/api';
import type { Page } from '../artworks/types';
import {
  adminUsersApi,
  ROLE_LABEL,
  VERIFICATION_LABEL,
  type AdminUser,
  type Role,
  type UserStatus,
} from './admin-api';

type Filter = 'all' | Role | 'suspended';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'collector', label: 'Nhà sưu tầm' },
  { id: 'seller', label: 'Nghệ sĩ' },
  { id: 'admin', label: 'Quản trị viên' },
  { id: 'suspended', label: 'Bị khóa' },
];
const SORTS = [
  { id: 'newest', label: 'Mới tham gia' },
  { id: 'oldest', label: 'Tham gia lâu nhất' },
  { id: 'last_login', label: 'Đăng nhập gần đây' },
  { id: 'name', label: 'Tên A–Z' },
];

/** Danh sách người dùng: tìm theo tên / email / tên nghệ sĩ, lọc vai trò / bị khóa. */
export function UsersTab() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState('newest');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<AdminUser> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    adminUsersApi
      .list(
        {
          q: search,
          role: filter !== 'all' && filter !== 'suspended' ? filter : undefined,
          status: filter === 'suspended' ? ('suspended' as UserStatus) : undefined,
          sort,
          page,
        },
        ctrl.signal,
      )
      .then(
        (d) => {
          setData(d);
          setError(null);
        },
        (e: unknown) => {
          if (!ctrl.signal.aborted)
            setError(e instanceof ApiError ? e.message : 'Không tải được danh sách người dùng');
        },
      );
    return () => ctrl.abort();
  }, [filter, search, sort, page]);

  return (
    <section className="crm-card">
      <div className="crm-toolbar">
        <Tabs<Filter>
          label="Lọc người dùng"
          value={filter}
          tabs={FILTERS}
          onChange={(f) => {
            setFilter(f);
            setPage(1);
          }}
        />
        <label className="admin-select">
          <span className="sr-only">Sắp xếp</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <SearchBox value={q} onChange={setQ} placeholder="Tìm tên, email, nghệ sĩ" />
      </div>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {!data ? (
        !error && <p className="field__hint crm-pad">Đang tải…</p>
      ) : data.items.length === 0 ? (
        <div className="ev-empty">
          <p className="ev-empty__title">Không có người dùng nào</p>
        </div>
      ) : (
        <div className="crm-table admin-table--users" role="table" aria-label="Người dùng">
          <div className="crm-table__head" role="row">
            <span role="columnheader">Người dùng</span>
            <span role="columnheader">Vai trò</span>
            <span role="columnheader">Trạng thái</span>
            <span role="columnheader">Hồ sơ nghệ sĩ</span>
            <span role="columnheader">Tham gia</span>
            <span role="columnheader">Đăng nhập gần nhất</span>
          </div>
          {data.items.map((u) => (
            <div key={u.id} className="crm-table__row" role="row">
              <span role="cell" className="admin-user">
                <Avatar name={u.fullName} url={u.avatarUrl} size={32} />
                <button
                  type="button"
                  className="crm-name"
                  onClick={() => navigate(`/admin/users/${u.id}`)}
                >
                  {u.fullName}
                </button>
                <span className="crm-muted-note crm-ellipsis">{u.email}</span>
              </span>
              <span role="cell">{ROLE_LABEL[u.role]}</span>
              <span role="cell">
                {u.status === 'suspended' ? (
                  <Badge tone="danger">Bị khóa</Badge>
                ) : (
                  <Badge tone={u.emailVerified ? 'ok' : 'muted'}>
                    {u.emailVerified ? 'Hoạt động' : 'Chưa xác minh email'}
                  </Badge>
                )}
              </span>
              <span role="cell" className="crm-ellipsis">
                {u.seller ? (
                  <>
                    @{u.seller.slug}{' '}
                    <span className="crm-muted-note">
                      {VERIFICATION_LABEL[u.seller.verificationStatus]}
                    </span>
                  </>
                ) : (
                  <span className="ev-muted">—</span>
                )}
              </span>
              <span role="cell">{formatDate(u.createdAt)}</span>
              <span role="cell">
                {u.lastLoginAt ? formatDate(u.lastLoginAt) : <span className="ev-muted">—</span>}
              </span>
            </div>
          ))}
        </div>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </section>
  );
}
