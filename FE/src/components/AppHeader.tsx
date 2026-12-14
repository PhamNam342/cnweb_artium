import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { useCartCount } from '../commerce/cart-store';
import { NotificationBell } from '../social/notifications/NotificationBell';
import { ConversationBadgeLink } from '../social/conversations/ConversationBadgeLink';
import { Icon } from './Icon';
import { UserMenu } from './UserMenu';
import { canBuy } from '../lib/roles';

/**
 * Thanh trên cùng của các trang sau đăng nhập (Figma top nav): logo + "Khám phá", "Moments", "Sự kiện";
 * bên phải nút đăng tác phẩm (nghệ sĩ), nút ＋ đăng moment, giỏ hàng, menu tài khoản.
 * Ô tìm kiếm nằm trong thanh tab của trang Khám phá (theo ghi chú Figma: bỏ search ở top nav).
 */
export function AppHeader() {
  const { user } = useAuth();
  const cartCount = useCartCount();
  if (!user) return <GuestHeader />;
  return (
    <header className="app-header">
      <div className="app-header__left">
        <Link to="/home" className="logo" style={{ fontSize: 24 }}>
          ARTIUM
        </Link>
        <nav className="app-header__nav" aria-label="Điều hướng chính">
          <NavLink to="/home" end className="app-header__link">
            Khám phá
          </NavLink>
          <NavLink to="/moments" end className="app-header__link">
            Moments
          </NavLink>
          <NavLink to="/events" className="app-header__link">
            Sự kiện
          </NavLink>
        </nav>
      </div>
      <div className="app-header__user">
        {user.role === 'seller' && (
          <Link to="/studio/artworks/new" className="btn btn--primary btn--sm app-header__cta">
            <Icon name="plus" size={16} />
            Đăng tác phẩm
          </Link>
        )}
        <Link
          to="/moments"
          className="app-header__plus"
          aria-label="Đăng moment"
          title="Đăng moment"
        >
          <Icon name="moment" size={18} />
        </Link>
        {canBuy(user) && (
          <Link to="/cart" className="cart-link" aria-label={`Giỏ hàng (${cartCount} tác phẩm)`}>
            <Icon name="cart" size={22} />
            {cartCount > 0 && (
              <span className="cart-link__count">{cartCount > 99 ? '99+' : cartCount}</span>
            )}
          </Link>
        )}
        <ConversationBadgeLink />
        <NotificationBell />
        <UserMenu />
      </div>
    </header>
  );
}

/** Header cho khách xem trang công khai (link chia sẻ): logo, Sự kiện, nút đăng nhập / đăng ký. */
function GuestHeader() {
  const location = useLocation();
  const from = { from: location.pathname + location.search };
  return (
    <header className="app-header">
      <div className="app-header__left">
        <Link to="/" className="logo" style={{ fontSize: 24 }}>
          ARTIUM
        </Link>
        <nav className="app-header__nav" aria-label="Điều hướng chính">
          <NavLink to="/events" className="app-header__link">
            Sự kiện
          </NavLink>
        </nav>
      </div>
      <div className="app-header__user">
        <Link to="/login" state={from} className="btn btn--outline btn--sm">
          Đăng nhập
        </Link>
        <Link to="/register" state={from} className="btn btn--primary btn--sm">
          Đăng ký
        </Link>
      </div>
    </header>
  );
}
