import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ApiError } from '../../lib/api';
import { MAX_COMMENT_LENGTH } from './types';

interface CommentComposerProps {
  /** Gửi nội dung đã trim. Throw => giữ nguyên chữ đã gõ và hiện lỗi. */
  onSubmit: (content: string) => Promise<void>;
  /** Nội dung ban đầu (sửa tại chỗ). */
  initial?: string;
  placeholder?: string;
  submitLabel?: string;
  /** "Đang trả lời <Tên>" kèm nút hủy. */
  replyingTo?: string | null;
  onCancelReply?: () => void;
  /** Có thì Esc gọi hàm này (hủy sửa) và hiện nút Hủy. */
  onCancel?: () => void;
  /** Xóa ô nhập sau khi gửi thành công (mặc định có; sửa tại chỗ thì không). */
  clearOnSuccess?: boolean;
  autoFocus?: boolean;
  ariaLabel?: string;
}

/**
 * Ô nhập bình luận. Enter gửi, Shift+Enter xuống dòng; textarea tự cao tối đa ~6 dòng;
 * bộ đếm x/1000 đỏ khi vượt. Chỉ là văn bản thuần — hiển thị lại bằng text, không HTML.
 */
export function CommentComposer({
  onSubmit,
  initial = '',
  placeholder = 'Viết bình luận…',
  submitLabel = 'Gửi',
  replyingTo,
  onCancelReply,
  onCancel,
  clearOnSuccess = true,
  autoFocus,
  ariaLabel = 'Nội dung bình luận',
}: CommentComposerProps) {
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  // tự cao theo nội dung; chiều cao tối đa do CSS (max-height ≈ 6 dòng) giới hạn, quá thì cuộn
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    if (!autoFocus) return;
    const el = ref.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);

  const trimmed = text.trim();
  const tooLong = text.length > MAX_COMMENT_LENGTH;
  const canSend = trimmed.length > 0 && !tooLong && !sending;

  async function submit() {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      await onSubmit(trimmed);
      if (clearOnSuccess) setText('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không gửi được bình luận, vui lòng thử lại.');
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault(); // Enter gửi; Shift+Enter để trình duyệt xuống dòng
      void submit();
    } else if (e.key === 'Escape' && onCancel) {
      e.preventDefault();
      onCancel();
    }
  }

  return (
    <div className="composer">
      {replyingTo && (
        <p className="composer__replying">
          Đang trả lời <strong>{replyingTo}</strong>
          <button type="button" className="btn-link" onClick={onCancelReply}>
            Hủy
          </button>
        </p>
      )}
      <textarea
        ref={ref}
        className="composer__input"
        rows={1}
        value={text}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={tooLong || undefined}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="composer__bar">
        <span
          className={tooLong ? 'composer__count composer__count--over' : 'composer__count'}
          aria-live="polite"
        >
          {text.length}/{MAX_COMMENT_LENGTH}
        </span>
        {onCancel && (
          <button type="button" className="btn btn--outline btn--sm" onClick={onCancel}>
            Hủy
          </button>
        )}
        <button
          type="button"
          className="btn btn--primary btn--sm"
          disabled={!canSend}
          onClick={() => void submit()}
        >
          {sending ? 'Đang gửi…' : submitLabel}
        </button>
      </div>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
