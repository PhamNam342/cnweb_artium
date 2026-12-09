import { Route, Routes, useParams } from 'react-router-dom';
import { GuestOnly, RequireAuth } from './auth/guards';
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
import { CartPage } from './commerce/CartPage';
import { CheckoutPage } from './commerce/CheckoutPage';
import { MockInvoicePaymentPage, MockPaymentPage } from './commerce/MockPaymentPage';
import { InvoiceEditorPage, InvoicesPage } from './commerce/InvoicesPage';
import { InvoicePayPage } from './commerce/InvoicePayPage';
import { PayoutsPage } from './commerce/PayoutsPage';
import { PromotionsPage } from './commerce/PromotionsPage';
import { AdminPage, RequireAdmin } from './admin/AdminPage';
import { VnpayReturnPage } from './commerce/VnpayReturnPage';
import { OrderDetailPage } from './commerce/OrderDetailPage';
import { OrdersPage } from './commerce/OrdersPage';
import { SellerOrdersPage } from './commerce/SellerOrdersPage';
import { AppLayout, RequireSeller, SiteLayout, StudioLayout } from './studio/StudioLayout';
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

function ArtworkRoute() {
  const { id } = useParams();
  return <ArtworkPage key={id} />;
}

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
      <Route path="/cart" element={signedIn(<CartPage />)} />
      <Route path="/checkout" element={signedIn(<CheckoutPage />)} />
      <Route path="/orders" element={signedIn(<OrdersPage />)} />
      <Route path="/orders/:id" element={signedIn(<OrderDetailPage />)} />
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
      <Route path="/studio/orders" element={studio(<SellerOrdersPage />)} />
      <Route path="/studio/invoices" element={studio(<InvoicesPage />)} />
      <Route path="/studio/invoices/new" element={studio(<InvoiceEditorPage key="new" />)} />
      <Route path="/studio/invoices/:id" element={studio(<InvoiceEditRoute />)} />
      <Route path="/studio/promotions" element={studio(<PromotionsPage />)} />
      <Route path="/studio/payouts" element={studio(<PayoutsPage />)} />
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
      <Route path="/artworks/:id" element={signedIn(<ArtworkRoute />)} />
      <Route
        path="/artists/:slug"
        element={
          <RequireAuth>
            <SiteLayout>
              <ArtistRoute />
            </SiteLayout>
          </RequireAuth>
        }
      />
      <Route path="/studio/artworks" element={studio(<InventoryPage />)} />
      <Route path="/studio/artworks/new" element={studio(<ArtworkEditorPage key="new" />)} />
      <Route path="/studio/artworks/:id/edit" element={studio(<EditArtworkRoute />)} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
