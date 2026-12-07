import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../lib/api';
import { followsApi } from '../social-api';
import type { UserSummary } from '../types';
import { UserChip } from '../UserChip';
import { FollowButton } from './FollowButton';
import type { FollowListTab } from './types';

interface FollowListDialogProps {
  userId: string;
  initialTab: FollowListTab;
  onClose: () => void;
  /** Báo cho component cha biết khi có thay đổi theo dõi bên trong dialog. */
  onFollowChange?: () => void;
}

const PAGE_SIZE = 20;

/**
 * Dialog danh sách Người theo dõi / Đang theo dõi.
 * - Esc để đóng, giữ focus trong dialog.
 * - Mỗi dòng gồm UserChip + FollowButton; hỗ trợ "Xem thêm".
 */
export function FollowListDialog({
  userId,
  initialTab,
  onClose,
  onFollowChange,
}: FollowListDialogProps) {
  const [tab, setTab] = useState<FollowListTab>(initialTab);
  const [items, setItems] = useState<UserSummary[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Giữ focus trong dialog + Esc đóng + khôi phục focus khi đóng
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previous?.focus();
    };
  }, [onClose]);

  const loadKey = `${userId}:${tab}`;
  const [prevKey, setPrevKey] = useState(loadKey);
  if (prevKey !== loadKey) {
    setPrevKey(loadKey);
    setStatus('loading');
    setError(null);
    setItems([]);
    setPage(1);
    setTotalPages(1);
  }

  useEffect(() => {
    let alive = true;
    const req =
      tab === 'followers'
        ? followsApi.followers(userId, { page: 1, pageSize: PAGE_SIZE })
        : followsApi.following(userId, { page: 1, pageSize: PAGE_SIZE });
    req
      .then((res) => {
        if (!alive) return;
        setItems(res.items);
        setPage(res.page);
        setTotalPages(res.totalPages);
        setStatus('ready');
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(e instanceof ApiError ? e.message : 'Không tải được danh sách.');
        setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [userId, tab]);

  async function loadMore() {
    if (loadingMore || page >= totalPages) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res =
        tab === 'followers'
          ? await followsApi.followers(userId, { page: next, pageSize: PAGE_SIZE })
          : await followsApi.following(userId, { page: next, pageSize: PAGE_SIZE });
      setItems((prev) => {
        const seen = new Set(prev.map((u) => u.id));
        return [...prev, ...res.items.filter((u) => !seen.has(u.id))];
      });
      setPage(res.page);
      setTotalPages(res.totalPages);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không tải thêm được danh sách.');
    } finally {
      setLoadingMore(false);
    }
  }

  function handleItemFollowChange(targetId: string, following: boolean) {
    setItems((prev) => prev.map((u) => (u.id === targetId ? { ...u, isFollowing: following } : u)));
    onFollowChange?.();
  }

  const emptyText = tab === 'followers' ? 'Chưa có ai theo dõi' : 'Chưa theo dõi ai';

  return (
    <div
      className="modal-backdrop follow-dialog__backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        className="modal modal--sm follow-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={tab === 'followers' ? 'Người theo dõi' : 'Đang theo dõi'}
      >
        <div className="follow-dialog__head">
          <div className="follow-tabs" role="tablist" aria-label="Danh sách theo dõi">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'followers'}
              className={
                tab === 'followers'
                  ? 'follow-tabs__tab follow-tabs__tab--active'
                  : 'follow-tabs__tab'
              }
              onClick={() => setTab('followers')}
            >
              Người theo dõi
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'following'}
              className={
                tab === 'following'
                  ? 'follow-tabs__tab follow-tabs__tab--active'
                  : 'follow-tabs__tab'
              }
              onClick={() => setTab('following')}
            >
              Đang theo dõi
            </button>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn"
            aria-label="Đóng"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="follow-dialog__body">
          {status === 'loading' && (
            <div className="page-center" style={{ minHeight: 120 }} role="status">
              <span className="spinner" aria-hidden="true" />
            </div>
          )}

          {error && (
            <p className="alert alert--error" role="alert">
              {error}
            </p>
          )}

          {status === 'ready' && items.length === 0 && (
            <p className="follow-dialog__empty">{emptyText}</p>
          )}

          {items.length > 0 && (
            <ul className="follow-list">
              {items.map((u) => (
                <li key={u.id} className="follow-list__item">
                  <UserChip
                    user={u}
                    size={36}
                    meta={u.sellerSlug ? `@${u.sellerSlug}` : undefined}
                  />
                  <FollowButton
                    userId={u.id}
                    initialFollowing={Boolean(u.isFollowing)}
                    onChange={(following) => handleItemFollowChange(u.id, following)}
                  />
                </li>
              ))}
            </ul>
          )}

          {status === 'ready' && page < totalPages && (
            <button
              type="button"
              className="btn btn--outline btn--sm follow-dialog__more"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore ? 'Đang tải…' : 'Xem thêm'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
