import { Link } from 'react-router-dom';

const COLUMNS: { title: string; links: { to: string; label: string }[] }[] = [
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
      { to: '/profile', label: 'Hồ sơ' },
      { to: '/cart', label: 'Giỏ hàng' },
      { to: '/orders', label: 'Đơn mua' },
      { to: '/moments', label: 'Moments' },
    ],
  },
  {
    title: 'Dành cho nghệ sĩ',
    links: [
      { to: '/studio/artworks', label: 'Kho tác phẩm' },
      { to: '/studio/artworks/new', label: 'Đăng tác phẩm' },
      { to: '/studio/orders', label: 'Đơn bán' },
    ],
  },
];

/** Chân trang đen bo cong (Figma footer), chỉ gồm các trang có thật trong Artium. */
export function SiteFooter() {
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
        {COLUMNS.map((c) => (
          <nav key={c.title} className="site-footer__col" aria-label={c.title}>
            <h2>{c.title}</h2>
            {c.links.map((l) => (
              <Link key={l.to} to={l.to}>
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
