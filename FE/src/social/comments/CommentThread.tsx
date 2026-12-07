import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/auth-context';
import { ApiError } from '../../lib/api';
import { commentsApi } from '../social-api';
import { CommentComposer } from './CommentComposer';
import { CommentItem } from './CommentItem';
import type { Comment, CommentTargetType } from './types';
import { appendUnique } from './utils';

interface CommentThreadProps {
  targetType: CommentTargetType;
  targetId: string;
  /** Số bình luận của đối tượng (vd. artwork.commentCount) để hiện ngay trên tiêu đề. */
  totalCount?: number;
}

interface RepliesState {
  items: Comment[];
  open: boolean;
  loading: boolean;
  page: number;
  totalPages: number;
}

const PAGE_SIZE = 20;
const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Khối bình luận của một tác phẩm / moment: danh sách câu gốc, trả lời 1 cấp, ô nhập. */
export function CommentThread({ targetType, targetId, totalCount }: CommentThreadProps) {
  const { user } = useAuth();
  const [roots, setRoots] = useState<Comment[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [count, setCount] = useState<number | null>(totalCount ?? null);
  const [replies, setReplies] = useState<Record<string, RepliesState>>({});
  const [replying, setReplying] = useState<Comment | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Đổi tác phẩm / moment hoặc totalCount: đặt lại ngay trong lúc render (không cần effect)
  const targetKey = `${targetType}:${targetId}`;
  const [prevKey, setPrevKey] = useState(targetKey);
  if (prevKey !== targetKey) {
    setPrevKey(targetKey);
    setStatus('loading');
    setError(null);
    setRoots([]);
    setReplies({});
    setCount(totalCount ?? null);
  }
  const [prevTotal, setPrevTotal] = useState(totalCount);
  if (prevTotal !== totalCount) {
    setPrevTotal(totalCount);
    setCount(totalCount ?? null);
  }

  const load = useCallback(() => {
    let alive = true;
    commentsApi
      .list({ targetType, targetId, page: 1, pageSize: PAGE_SIZE })
      .then((p) => {
        if (!alive) return;
        setRoots(p.items);
        setPage(1);
        setTotalPages(p.totalPages);
        setReplies({});
        setReplying(null);
        setStatus('ready');
        // không có totalCount từ trang cha: ước lượng bằng số câu gốc + số trả lời đang có
        setCount((c) => c ?? p.items.reduce((n, r) => n + 1 + r.replyCount, 0));
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(errMsg(e, 'Không tải được bình luận'));
        setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [targetType, targetId]);

  useEffect(() => load(), [load, attempt]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const p = await commentsApi.list({
        targetType,
        targetId,
        page: page + 1,
        pageSize: PAGE_SIZE,
      });
      setRoots((r) => appendUnique(r, p.items));
      setPage(p.page);
      setTotalPages(p.totalPages);
    } catch (e) {
      setError(errMsg(e, 'Không tải thêm được bình luận'));
    } finally {
      setLoadingMore(false);
    }
  }

  const patchReplies = (rootId: string, patch: Partial<RepliesState>) =>
    setReplies((s) => ({
      ...s,
      [rootId]: {
        items: [],
        open: false,
        loading: false,
        page: 0,
        totalPages: 1,
        ...s[rootId],
        ...patch,
      },
    }));

  async function loadReplies(rootId: string, next = 1) {
    patchReplies(rootId, { loading: true, open: true });
    try {
      const p = await commentsApi.replies(rootId, { page: next, pageSize: PAGE_SIZE });
      setReplies((s) => {
        const prev = s[rootId];
        return {
          ...s,
          [rootId]: {
            open: true,
            loading: false,
            page: p.page,
            totalPages: p.totalPages,
            items: next === 1 ? p.items : appendUnique(prev?.items ?? [], p.items),
          },
        };
      });
    } catch (e) {
      patchReplies(rootId, { loading: false });
      setError(errMsg(e, 'Không tải được câu trả lời'));
    }
  }

  function toggleReplies(root: Comment) {
    const st = replies[root.id];
    if (st?.open) patchReplies(root.id, { open: false });
    else if (st && st.page > 0) patchReplies(root.id, { open: true });
    else void loadReplies(root.id);
  }

  async function submitNew(content: string) {
    const c = await commentsApi.create({ targetType, targetId, content });
    setRoots((r) => appendUnique(r, [c]));
    setCount((n) => (n ?? 0) + 1);
  }

  async function submitReply(root: Comment, content: string) {
    const c = await commentsApi.create({
      targetType,
      targetId,
      content,
      parentId: replying?.id ?? root.id,
    });
    setRoots((r) => r.map((x) => (x.id === root.id ? { ...x, replyCount: x.replyCount + 1 } : x)));
    setCount((n) => (n ?? 0) + 1);
    setReplying(null);
    const st = replies[root.id];
    if (st && st.page > 0) {
      // đã tải: thêm xuống cuối (nếu còn trang sau thì để trang sau tự có)
      patchReplies(root.id, {
        open: true,
        items: st.page >= st.totalPages ? appendUnique(st.items, [c]) : st.items,
      });
    } else if (root.replyCount > 0) {
      await loadReplies(root.id); // chưa tải câu nào: lấy trang đầu (đã gồm câu vừa gửi)
    } else {
      patchReplies(root.id, { open: true, items: [c], page: 1, totalPages: 1 });
    }
  }

  async function update(c: Comment, content: string) {
    const u = await commentsApi.update(c.id, { content });
    if (c.parentId) {
      patchReplies(c.parentId, {
        items: (replies[c.parentId]?.items ?? []).map((x) => (x.id === c.id ? u : x)),
      });
    } else {
      setRoots((r) => r.map((x) => (x.id === c.id ? u : x)));
    }
  }

  async function remove(c: Comment) {
    await commentsApi.remove(c.id);
    setCount((n) => Math.max(0, (n ?? 1) - 1));
    if (replying && (replying.id === c.id || replying.parentId === c.id)) setReplying(null);
    if (!c.parentId) {
      // câu gốc còn trả lời => vẫn hiện "Bình luận đã bị xóa"; không còn => biến mất
      setRoots((r) =>
        c.replyCount > 0
          ? r.map((x) =>
              x.id === c.id
                ? { ...x, deleted: true, content: null, canEdit: false, canDelete: false }
                : x,
            )
          : r.filter((x) => x.id !== c.id),
      );
      return;
    }
    const rootId = c.parentId;
    patchReplies(rootId, { items: (replies[rootId]?.items ?? []).filter((x) => x.id !== c.id) });
    setRoots((r) =>
      r
        .map((x) => (x.id === rootId ? { ...x, replyCount: Math.max(0, x.replyCount - 1) } : x))
        // câu gốc đã xóa mà hết trả lời thì không còn hiện nữa
        .filter((x) => !(x.id === rootId && x.deleted && x.replyCount === 0)),
    );
  }

  const canComment = !!user;

  return (
    <section className="comments" aria-label="Bình luận">
      <h2 className="comments__title">Bình luận{count !== null ? ` (${count})` : ''}</h2>

      {canComment ? (
        <CommentComposer onSubmit={submitNew} ariaLabel="Viết bình luận" />
      ) : (
        <p className="field__hint">
          <Link to="/login">Đăng nhập</Link> để bình luận.
        </p>
      )}

      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}

      {status === 'loading' && (
        <div className="page-center" style={{ minHeight: 96 }} role="status">
          <span className="spinner" aria-hidden="true" />
        </div>
      )}
      {status === 'error' && (
        <button
          type="button"
          className="btn btn--outline btn--sm"
          onClick={() => {
            setStatus('loading');
            setError(null);
            setAttempt((n) => n + 1);
          }}
        >
          Thử lại
        </button>
      )}
      {status === 'ready' && roots.length === 0 && (
        <p className="comments__empty">Chưa có bình luận nào. Hãy là người đầu tiên.</p>
      )}

      <ul className="comments__list">
        {roots.map((root) => {
          const st = replies[root.id];
          const replyingHere =
            replying && (replying.id === root.id || replying.parentId === root.id)
              ? replying
              : null;
          return (
            <li key={root.id} className="comments__thread">
              <CommentItem
                comment={root}
                canReply={canComment}
                onReply={setReplying}
                onUpdate={update}
                onDelete={remove}
              />
              {root.replyCount > 0 && (
                <button
                  type="button"
                  className="btn-link comments__toggle"
                  onClick={() => toggleReplies(root)}
                  disabled={st?.loading}
                >
                  {st?.open ? 'Ẩn câu trả lời' : `Xem ${root.replyCount} câu trả lời`}
                </button>
              )}
              {(st?.open || replyingHere) && (
                <div className="comments__replies">
                  {st?.open &&
                    st.items.map((r) => (
                      <CommentItem
                        key={r.id}
                        comment={r}
                        isReply
                        canReply={canComment}
                        onReply={setReplying}
                        onUpdate={update}
                        onDelete={remove}
                      />
                    ))}
                  {st?.open && st.page < st.totalPages && (
                    <button
                      type="button"
                      className="btn-link"
                      disabled={st.loading}
                      onClick={() => void loadReplies(root.id, st.page + 1)}
                    >
                      Xem thêm câu trả lời
                    </button>
                  )}
                  {replyingHere && (
                    <CommentComposer
                      autoFocus
                      ariaLabel="Viết câu trả lời"
                      placeholder="Viết câu trả lời…"
                      replyingTo={replyingHere.author.fullName}
                      onCancelReply={() => setReplying(null)}
                      onSubmit={(content) => submitReply(root, content)}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {status === 'ready' && page < totalPages && (
        <button
          type="button"
          className="btn btn--outline comments__more"
          disabled={loadingMore}
          onClick={() => void loadMore()}
        >
          {loadingMore ? 'Đang tải…' : 'Xem thêm bình luận'}
        </button>
      )}
    </section>
  );
}
