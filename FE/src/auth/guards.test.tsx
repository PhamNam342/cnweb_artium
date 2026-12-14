import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthContext, type AuthContextValue } from './auth-context';
import { GuestOnly } from './guards';

function renderLogin(entry: string | { pathname: string; state: unknown }) {
  render(
    <AuthContext.Provider value={{ status: 'authenticated' } as unknown as AuthContextValue}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/login"
            element={
              <GuestOnly>
                <p>form</p>
              </GuestOnly>
            }
          />
          <Route path="/home" element={<p>trang home</p>} />
          <Route path="/events/:id" element={<p>trang sự kiện</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('GuestOnly', () => {
  it('đã đăng nhập, không có trang cũ => /home', () => {
    renderLogin('/login');
    expect(screen.getByText('trang home')).toBeInTheDocument();
  });

  it('vừa đăng nhập từ link chia sẻ => quay lại đúng trang (state.from hoặc ?next=)', () => {
    renderLogin({ pathname: '/login', state: { from: '/events/e1' } });
    expect(screen.getByText('trang sự kiện')).toBeInTheDocument();
  });

  it('không nhảy sang site khác qua ?next=//…', () => {
    renderLogin('/login?next=//evil.example');
    expect(screen.getByText('trang home')).toBeInTheDocument();
  });
});
