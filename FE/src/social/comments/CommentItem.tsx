import { useState } from 'react';
import { Menu } from '../../components/Menu';
import { ReportDialog } from '../ReportDialog';
import { LikeButton } from '../reactions/LikeButton';
import { UserChip } from '../UserChip';
import { CommentComposer } from './CommentComposer';
import type { Comment } from './types';
import { relativeTime } from './utils';

interface CommentItemProps {
  comment: Comment;
  /** Người xem đã đăng nhập mới trả lời được. */
  canReply: boolean;
  isReply?: boolean;
  onReply: (c: Comment) => void;
  onUpdate: (c: Comment, content: string) => Promise<void>;
  onDelete: (c: Comment) => Promise<void>;
}

/** Một bình luận (gốc hoặc trả lời): nội dung, thời gian, ♥, Trả lời, menu ⋯ Sửa / Xóa, sửa tại chỗ. */
export function CommentItem({
  comment: c,
  canReply,
  isReply = false,
  onReply,
  onUpdate,
  onDelete,
}: CommentItemProps) {
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Người xem đã đăng nhập (trả lời được) và không phải tác giả => báo cáo được
  const canReport = canReply && !c.canEdit;

  async function remove() {
    if (!window.confirm('Xóa bình luận này?')) return;
    setError(null);
    try {
      await onDelete(c);
    } catch {
      setError('Không xóa được bình luận, vui lòng thử lại.');
    }
  }

  const meta = (
    <>
      <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString('vi-VN')}>
        {relativeTime(c.createdAt)}
      </time>
      {c.editedAt && <span> · (đã sửa)</span>}
    </>
  );

  if (c.deleted) {
    return (
      <div className="comment comment--deleted">
        <p className="comment__deleted">Bình luận đã bị xóa</p>
      </div>
    );
  }

  return (
    <div className={isReply ? 'comment comment--reply' : 'comment'}>
      <div className="comment__head">
        <UserChip user={c.author} size={isReply ? 28 : 36} meta={meta} />
        {(c.canEdit || c.canDelete || canReport) && !editing && (
          <Menu label="Thao tác với bình luận">
            {(close) => (
              <>
                {c.canEdit && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu__item"
                    onClick={() => {
                      close();
                      setEditing(true);
                    }}
                  >
                    Sửa
                  </button>
                )}
                {c.canDelete && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu__item menu__item--danger"
                    onClick={() => {
                      close();
                      void remove();
                    }}
                  >
                    Xóa
                  </button>
                )}
                {canReport && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu__item"
                    onClick={() => {
                      close();
                      setReporting(true);
                    }}
                  >
                    Báo cáo
                  </button>
                )}
              </>
            )}
          </Menu>
        )}
      </div>
      {reporting && (
        <ReportDialog targetType="comment" targetId={c.id} onClose={() => setReporting(false)} />
      )}

      {editing ? (
        <CommentComposer
          initial={c.content ?? ''}
          submitLabel="Lưu"
          clearOnSuccess={false}
          autoFocus
          ariaLabel="Sửa bình luận"
          onCancel={() => setEditing(false)}
          onSubmit={async (content) => {
            await onUpdate(c, content);
            setEditing(false);
          }}
        />
      ) : (
        <>
          {/* React tự escape: chỉ hiển thị dạng text, không dùng dangerouslySetInnerHTML */}
          <p className="comment__body">{c.content}</p>
          <div className="comment__actions">
            <LikeButton
              targetType="comment"
              targetId={c.id}
              initial={{ liked: c.likedByMe, count: c.likeCount }}
              size="sm"
            />
            {canReply && (
              <button type="button" className="btn-link" onClick={() => onReply(c)}>
                Trả lời
              </button>
            )}
          </div>
        </>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
