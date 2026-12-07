import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/auth-context';
import { followsApi } from '../social-api';

interface FollowButtonProps {
  userId: string;
  initialFollowing: boolean;
  onChange?: (following: boolean, followerCount: number) => void;
  className?: string;
}

/**
 * Nút Theo dõi / Đang theo dõi (rê chuột hiện "Bỏ theo dõi").
 * - Ẩn khi userId là chính mình.
 * - Chưa đăng nhập: bấm sẽ chuyển tới /login?next=<trang hiện tại>.
 * - Đổi trạng thái ngay khi bấm, lỗi thì trả lại như cũ; đang gửi thì chặn bấm thêm.
 */
export function FollowButton({ userId, initialFollowing, onChange, className }: FollowButtonProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [following, setFollowing] = useState(initialFollowing);
  const [prevInitial, setPrevInitial] = useState(initialFollowing);
  const [busy, setBusy] = useState(false);
  const [hovered, setHovered] = useState(false);

  if (prevInitial !== initialFollowing) {
    setPrevInitial(initialFollowing);
    setFollowing(initialFollowing);
  }

  if (user?.id === userId) return null;

  async function toggle() {
    if (busy) return;
    if (!user) {
      const next = `${location.pathname}${location.search}`;
      navigate(`/login?next=${encodeURIComponent(next)}`);
      return;
    }

    const prev = following;
    const next = !prev;
    setFollowing(next);
    setHovered(false);
    setBusy(true);
    try {
      const res = next ? await followsApi.follow(userId) : await followsApi.unfollow(userId);
      setFollowing(res.following);
      onChange?.(res.following, res.followerCount);
    } catch {
      setFollowing(prev);
    } finally {
      setBusy(false);
    }
  }

  const showUnfollow = following && hovered && !busy;
  const label = following ? (showUnfollow ? 'Bỏ theo dõi' : 'Đang theo dõi') : 'Theo dõi';
  const cls = [
    'btn',
    'btn--sm',
    following ? 'btn--outline' : 'btn--primary',
    'follow-btn',
    showUnfollow ? 'follow-btn--danger' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={cls}
      aria-pressed={following}
      disabled={busy}
      onClick={() => void toggle()}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {label}
    </button>
  );
}
