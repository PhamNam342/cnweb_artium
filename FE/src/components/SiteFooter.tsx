import { Link } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import type { User } from '../lib/types';

type Link_ = { to: string; label: string; show?: (u: User | null) => boolean };
const signed = (u: User | null) => !!u;
const buyer = (u: User | null) => u?.role === 'collector';
const seller = (u: User | null) => u?.role === 'seller';

const COLUMNS: { title: string; links: Link_[] }[] = [
  {
    title: 'Khám phá',
    links: [
      { to: '/home', label: 'Nổi bật' },
      { to: '/home?tab=artworks', label: 'Tác phẩm' },
      { to: '/home?tab=profiles', label: 'Nghệ sĩ' },
      { to: '/home?tab=inspired', label: 'Cảm hứng' },
    ],
  },
  {
    title: 'Tài khoản',
    links: [
      { to: '/login', label: 'Đăng nhập', show: (u) => !u },
      { to: '/register', label: 'Tạo tài khoản', show: (u) => !u },
      { to: '/profile', label: 'Hồ sơ', show: signed },
      { to: '/cart', label: 'Giỏ hàng', show: buyer },
      { to: '/orders', label: 'Đơn mua', show: buyer },
      { to: '/moments', label: 'Moments', show: signed },
      { to: '/events', label: 'Sự kiện' },
    ],
  },
  {
    title: 'Dành cho nghệ sĩ',
    links: [
      { to: '/studio/artworks', label: 'Kho tác phẩm', show: seller },
      { to: '/studio/artworks/new', label: 'Đăng tác phẩm', show: seller },
      { to: '/studio/orders', label: 'Đơn bán', show: seller },
      { to: '/register', label: 'Mở gian hàng nghệ sĩ', show: (u) => !u },
    ],
  },
];

/** Chân trang đen bo cong (Figma footer), chỉ gồm các trang có thật trong Artium. */
export function SiteFooter() {
  const { user } = useAuth();
  // Chỉ hiện link người xem dùng được (người mua không thấy mục của nghệ sĩ và ngược lại)
  const columns = COLUMNS.map((c) => ({
    ...c,
    links: c.links.filter((l) => !l.show || l.show(user)),
  })).filter((c) => c.links.length > 0);
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <span className="logo">ARTIUM</span>
          <p>
            Nơi nghệ sĩ Việt trưng bày, kể chuyện sáng tác và bán tác phẩm trực tiếp tới nhà sưu
            tầm.
          </p>
        </div>
        {columns.map((c) => (
          <nav key={c.title} className="site-footer__col" aria-label={c.title}>
            <h2>{c.title}</h2>
            {c.links.map((l) => (
              <Link key={l.to + l.label} to={l.to}>
                {l.label}
              </Link>
            ))}
          </nav>
        ))}
      </div>
      <p className="site-footer__copy">© {new Date().getFullYear()} Artium · Đồ án CNWeb</p>
    </footer>
  );
}
