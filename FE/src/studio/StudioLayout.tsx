import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { AppHeader } from '../components/AppHeader';
import { SiteFooter } from '../components/SiteFooter';
import { Icon, type IconName } from '../components/Icon';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end: boolean;
  sellerOnly?: boolean;
  adminOnly?: boolean;
}

/**
 * Menu trái theo Figma "Profile Pages Side Bar": các nhóm cách nhau bằng đường kẻ.
 * Theo sidebar Figma: chung · công cụ (sự kiện, kho, bán hàng, danh bạ, email) · Private Views + khuyến mãi · mua hàng / quản trị.
 */
const GROUPS: NavItem[][] = [
  [
    { to: '/home', label: 'Khám phá', icon: 'compass', end: true },
    { to: '/profile', label: 'Hồ sơ', icon: 'user', end: true },
    { to: '/moments', label: 'Moments', icon: 'moment', end: true },
  ],
  [
    { to: '/studio/summary', label: 'Tổng quan', icon: 'chartBar', end: true, sellerOnly: true },
    { to: '/events', label: 'Sự kiện', icon: 'calendar', end: false },
    {
      to: '/studio/artworks',
      label: 'Kho tác phẩm',
      icon: 'inventory',
      end: false,
      sellerOnly: true,
    },
    { to: '/studio/orders', label: 'Đơn bán', icon: 'truck', end: true, sellerOnly: true },
    { to: '/studio/invoices', label: 'Hóa đơn', icon: 'invoice', end: false, sellerOnly: true },
    { to: '/studio/payouts', label: 'Doanh thu', icon: 'wallet', end: true, sellerOnly: true },
    {
      to: '/studio/contacts',
      label: 'Danh bạ khách',
      icon: 'userGroup',
      end: true,
      sellerOnly: true,
    },
    {
      to: '/studio/campaigns',
      label: 'Email marketing',
      icon: 'envelope',
      end: false,
      sellerOnly: true,
    },
    { to: '/studio/site', label: 'Trang portfolio', icon: 'link', end: true, sellerOnly: true },
  ],
  [
    {
      to: '/studio/private-views',
      label: 'Private Views',
      icon: 'privateView',
      end: false,
      sellerOnly: true,
    },
    { to: '/studio/promotions', label: 'Khuyến mãi', icon: 'tag', end: true, sellerOnly: true },
  ],
  [
    { to: '/orders', label: 'Đơn mua', icon: 'receipt', end: false },
    { to: '/admin', label: 'Quản trị', icon: 'shield', end: false, adminOnly: true },
  ],
];

/** Khung chung cho mọi trang sau đăng nhập: header + menu trái 240px + nội dung trải hết chiều ngang. */
export function AppLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { user } = useAuth();
  const groups = GROUPS.map((g) =>
    g.filter(
      (n) => (!n.sellerOnly || user?.role === 'seller') && (!n.adminOnly || user?.role === 'admin'),
    ),
  ).filter((g) => g.length > 0);
  return (
    <>
      <AppHeader />
      <div className="studio">
        <nav className="studio__nav" aria-label="Điều hướng chính">
          {groups.map((g, i) => (
            <div key={i} className="studio__group">
              {g.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} className="studio__link">
                  <Icon name={n.icon} size={24} />
                  {n.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <main className="studio__main" data-wide={wide || undefined}>
          {children}
        </main>
      </div>
    </>
  );
}

/** Khung trang Khám phá (Figma "Main Discover Page"): header + nội dung rộng hết màn hình + footer, không có menu trái. */
export function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppHeader />
      <main className="site-main">{children}</main>
      <SiteFooter />
    </>
  );
}

/** Giữ tên cũ cho các trang studio. */
export const StudioLayout = AppLayout;

/** Chỉ tài khoản nghệ sĩ mới vào được trang studio. */
export function RequireSeller({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role === 'seller') return <>{children}</>;
  return (
    <AppLayout>
      <div className="empty">
        <h1 style={{ fontSize: 24 }}>Trang dành cho nghệ sĩ</h1>
        <p className="empty__title" style={{ maxWidth: 420 }}>
          Tài khoản của bạn là tài khoản nhà sưu tầm. Chỉ tài khoản nghệ sĩ hoặc gallery mới đăng
          được tác phẩm.
        </p>
        <Link to="/home" className="btn btn--outline">
          Về trang Khám phá
        </Link>
      </div>
    </AppLayout>
  );
}
