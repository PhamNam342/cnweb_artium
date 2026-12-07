import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/auth-context';
import { Icon } from '../../components/Icon';
import { reactionsApi, type LikeTargetType, type ReactionState } from '../social-api';
import { compactCount } from './count';

/**
 * Nút tym: bấm là đổi ngay (tim đỏ, +1); API lỗi thì trả lại như cũ. Đang gửi thì bỏ qua lần bấm tiếp.
 * Chưa đăng nhập => chuyển tới trang đăng nhập.
 */
export function LikeButton({
  targetType,
  targetId,
  initial,
  size = 'md',
  onChange,
}: {
  targetType: LikeTargetType;
  targetId: string;
  initial: ReactionState;
  size?: 'sm' | 'md';
  onChange?: (s: ReactionState) => void;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  // Trang cha nạp số mới (VD: status cả trang) => dùng số đó; so với lần trước trang cha đưa vào
  const [seen, setSeen] = useState(initial);
  if (seen.liked !== initial.liked || seen.count !== initial.count) {
    setSeen(initial);
    if (!busy) setState(initial);
  }

  async function toggle() {
    if (!user) {
      navigate('/login', { state: { from: window.location.pathname } });
      return;
    }
    if (busy) return;
    const before = state;
    const next = {
      liked: !before.liked,
      count: Math.max(0, before.count + (before.liked ? -1 : 1)),
    };
    setState(next);
    setBusy(true);
    setError(false);
    try {
      const res = await (before.liked
        ? reactionsApi.unlike(targetType, targetId)
        : reactionsApi.like(targetType, targetId));
      setState(res);
      onChange?.(res);
    } catch {
      setState(before);
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className={`like-btn like-btn--${size}`}
      aria-pressed={state.liked}
      aria-label={`${state.liked ? 'Bỏ thích' : 'Thích'} (${state.count})`}
      title={error ? 'Không thực hiện được, thử lại' : undefined}
      data-error={error || undefined}
      onClick={() => void toggle()}
    >
      <Icon
        name="heart"
        size={size === 'sm' ? 16 : 20}
        fill={state.liked ? 'currentColor' : 'none'}
      />
      <span>{compactCount(state.count)}</span>
    </button>
  );
}
