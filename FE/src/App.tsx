import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { GuestOnly, RequireAuth, WaitForAuth } from './auth/guards';
import { HomePage } from './pages/HomePage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './pages/PasswordPages';
import { RegisterPage } from './pages/RegisterPage';
import { ProfilePage } from './pages/ProfilePage';
import { ArtworkPage } from './discover/ArtworkPage';
import { ArtistPage } from './discover/ArtistPage';
import { ArtworkEditorPage } from './artworks/ArtworkEditorPage';
import { InventoryPage } from './artworks/InventoryPage';
import { MomentsPage } from './social/moments/MomentsPage';
import { MessagesPage } from './social/conversations/MessagesPage';
import { EventDetailPage } from './events/EventDetailPage';
import { EventsPage } from './events/EventsPage';
import { EventGuestsPage } from './events/EventGuestsPage';
import { EventRsvpPage } from './events/EventRsvpPage';
import { CartPage } from './commerce/CartPage';
import { CheckoutPage } from './commerce/CheckoutPage';
import { MockInvoicePaymentPage, MockPaymentPage } from './commerce/MockPaymentPage';
import { InvoiceEditorPage, InvoicesPage } from './commerce/InvoicesPage';
import { InvoicePayPage } from './commerce/InvoicePayPage';
import { PromotionsPage } from './commerce/PromotionsPage';
import { AdminPage, RequireAdmin } from './admin/AdminPage';
import { AdminUserPage } from './admin/AdminUserPage';
import { VnpayReturnPage } from './commerce/VnpayReturnPage';
import { OrderDetailPage } from './commerce/OrderDetailPage';
import { OrdersPage } from './commerce/OrdersPage';
import { SellerOrdersPage } from './commerce/SellerOrdersPage';
import {
  AppLayout,
  OpenLayout,
  RequireBuyer,
  RequireSeller,
  SiteLayout,
  StudioLayout,
} from './studio/StudioLayout';
import { SummaryPage } from './studio/SummaryPage';
import { PublicSitePage } from './site/PublicSitePage';
import { SiteEditorPage } from './site/SiteEditorPage';
import { ContactsPage } from './crm/ContactsPage';
import { CampaignsPage } from './crm/CampaignsPage';
import { CampaignPage } from './crm/CampaignPage';
import { PrivateViewGuestsPage, PrivateViewPage, PrivateViewsPage } from './crm/PrivateViewsPage';
import { PublicPrivateViewPage } from './crm/PublicPrivateViewPage';
import type { ReactNode } from 'react';

/** Đổi id => dựng lại trang sửa (không giữ state của tác phẩm trước). */
function EditArtworkRoute() {
  const { id } = useParams();
  return <ArtworkEditorPage key={id} />;
}

/** Trang sau đăng nhập dùng chung header + menu trái. */
const signedIn = (page: ReactNode) => (
  <RequireAuth>
    <AppLayout>{page}</AppLayout>
  </RequireAuth>
);

/**
 * Trang ai cũng xem được (link chia sẻ tác phẩm / nghệ sĩ / sự kiện): khách thấy header rút gọn có nút
 * đăng nhập; thao tác cần tài khoản (mua, tym, nhắn tin, đăng ký) sẽ đưa sang /login rồi quay lại.
 */
const openPage = (page: ReactNode, layout: 'app' | 'site' = 'app') => (
  <WaitForAuth>
    {layout === 'site' ? <SiteLayout>{page}</SiteLayout> : <OpenLayout>{page}</OpenLayout>}
  </WaitForAuth>
);

const wideSignedIn = (page: ReactNode) => (
  <RequireAuth>
    <AppLayout wide>{page}</AppLayout>
  </RequireAuth>
);

function ArtistRoute() {
  const { slug } = useParams();
  return <ArtistPage key={slug} />;
}

function InvoiceEditRoute() {
  const { id } = useParams();
  return <InvoiceEditorPage key={id} />;
}

function InvoicePayRoute() {
  const { id } = useParams();
  return <InvoicePayPage key={id} />;
}

function EventRoute() {
  const { id } = useParams();
  return <EventDetailPage key={id} />;
}

/** Đường dẫn cũ /studio/events/:id → trang sự kiện (quản lý nằm ngay trên trang chi tiết). */
function LegacyEventRoute() {
  const { id } = useParams();
  return <Navigate to={`/events/${id}`} replace />;
}

/** Đổi chiến dịch => dựng lại trang. */
function CampaignRoute() {
  const { id } = useParams();
  return <CampaignPage key={id} />;
}

function PrivateViewRoute() {
  const { id } = useParams();
  return <PrivateViewPage key={id} />;
}

function PrivateViewGuestsRoute() {
  const { id } = useParams();
  return <PrivateViewGuestsPage key={id} />;
}

function PublicSiteRoute() {
  const { slug } = useParams();
  return <PublicSitePage key={slug} />;
}

function ArtworkRoute() {
  const { id } = useParams();
  return <ArtworkPage key={id} />;
}

/** Trang mua hàng: cần đăng nhập + tài khoản nhà sưu tầm. */
const buyer = (page: ReactNode) => (
  <RequireAuth>
    <RequireBuyer>
      <AppLayout>{page}</AppLayout>
    </RequireBuyer>
  </RequireAuth>
);

/** Trang quản lý của nghệ sĩ: cần đăng nhập + tài khoản seller. */
const studio = (page: ReactNode) => (
  <RequireAuth>
    <RequireSeller>
      <StudioLayout>{page}</StudioLayout>
    </RequireSeller>
  </RequireAuth>
);

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route
        path="/login"
        element={
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        }
      />
      <Route
        path="/register"
        element={
          <GuestOnly>
            <RegisterPage />
          </GuestOnly>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <GuestOnly>
            <ForgotPasswordPage />
          </GuestOnly>
        }
      />
      {/* Link trong email: backend tạo theo WEB_ORIGIN/reset-password và /verify-email */}
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route
        path="/home"
        element={
          <RequireAuth>
            <HomePage />
          </RequireAuth>
        }
      />
      <Route path="/profile" element={signedIn(<ProfilePage />)} />
      <Route path="/moments" element={signedIn(<MomentsPage />)} />
      <Route path="/messages" element={wideSignedIn(<MessagesPage />)} />
      <Route path="/messages/:id" element={wideSignedIn(<MessagesPage />)} />
      <Route path="/events" element={openPage(<EventsPage />)} />
      <Route path="/events/:id" element={openPage(<EventRoute />)} />
      <Route path="/events/:id/guests" element={signedIn(<EventGuestsPage />)} />
      <Route path="/events/rsvp/:token" element={<EventRsvpPage />} />
      <Route path="/cart" element={buyer(<CartPage />)} />
      <Route path="/checkout" element={buyer(<CheckoutPage />)} />
      <Route path="/orders" element={buyer(<OrdersPage />)} />
      <Route path="/orders/:id" element={buyer(<OrderDetailPage />)} />
      <Route
        path="/payments/mock/:orderId"
        element={
          <RequireAuth>
            <MockPaymentPage />
          </RequireAuth>
        }
      />
      <Route
        path="/payments/vnpay/return"
        element={
          <RequireAuth>
            <VnpayReturnPage />
          </RequireAuth>
        }
      />
      <Route path="/studio/summary" element={studio(<SummaryPage />)} />
      <Route path="/studio/site" element={studio(<SiteEditorPage />)} />
      <Route path="/studio/orders" element={studio(<SellerOrdersPage />)} />
      <Route path="/studio/invoices" element={studio(<InvoicesPage />)} />
      <Route path="/studio/invoices/new" element={studio(<InvoiceEditorPage key="new" />)} />
      <Route path="/studio/invoices/:id" element={studio(<InvoiceEditRoute />)} />
      <Route path="/studio/promotions" element={studio(<PromotionsPage />)} />
      <Route path="/studio/contacts" element={studio(<ContactsPage />)} />
      <Route path="/studio/campaigns" element={studio(<CampaignsPage />)} />
      <Route path="/studio/campaigns/:id" element={studio(<CampaignRoute />)} />
      <Route path="/studio/private-views" element={studio(<PrivateViewsPage />)} />
      <Route path="/studio/private-views/:id" element={studio(<PrivateViewRoute />)} />
      <Route path="/studio/private-views/:id/guests" element={studio(<PrivateViewGuestsRoute />)} />
      <Route path="/pv/:token" element={<PublicPrivateViewPage />} />
      <Route path="/site/:slug" element={<PublicSiteRoute />} />
      <Route path="/studio/events" element={<Navigate to="/events" replace />} />
      <Route path="/studio/events/new" element={<Navigate to="/events?create=1" replace />} />
      <Route path="/studio/events/:id" element={<LegacyEventRoute />} />
      <Route path="/invoices/:id" element={signedIn(<InvoicePayRoute />)} />
      <Route
        path="/payments/mock/invoice/:invoiceId"
        element={
          <RequireAuth>
            <MockInvoicePaymentPage />
          </RequireAuth>
        }
      />
      <Route
        path="/admin"
        element={
          <RequireAuth>
            <RequireAdmin>
              <AppLayout>
                <AdminPage />
              </AppLayout>
            </RequireAdmin>
          </RequireAuth>
        }
      />
      <Route
        path="/admin/users/:id"
        element={
          <RequireAuth>
            <RequireAdmin>
              <AppLayout>
                <AdminUserPage />
              </AppLayout>
            </RequireAdmin>
          </RequireAuth>
        }
      />
      <Route path="/artworks/:id" element={openPage(<ArtworkRoute />, 'site')} />
      <Route path="/artists/:slug" element={openPage(<ArtistRoute />, 'site')} />
      <Route path="/studio/artworks" element={studio(<InventoryPage />)} />
      <Route path="/studio/artworks/new" element={studio(<ArtworkEditorPage key="new" />)} />
      <Route path="/studio/artworks/:id/edit" element={studio(<EditArtworkRoute />)} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
