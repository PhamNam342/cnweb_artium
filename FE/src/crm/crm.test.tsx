import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import { ApiError } from '../lib/api';
import type { User } from '../lib/types';
import { CampaignPage } from './CampaignPage';
import { ContactsPage } from './ContactsPage';
import { toImportRows } from './csv';
import { rate, ruleText, splitTags } from './labels';
import { PrivateViewPage } from './PrivateViewsPage';
import { PublicPrivateViewPage } from './PublicPrivateViewPage';
import type { Campaign, Contact, PrivateView } from './types';

const m = vi.hoisted(() => ({
  contacts: vi.fn(),
  tags: vi.fn(),
  segments: vi.fn(),
  bulk: vi.fn(),
  addMembers: vi.fn(),
  createContact: vi.fn(),
  campaign: vi.fn(),
  audience: vi.fn(),
  saveCampaign: vi.fn(),
  schedule: vi.fn(),
  sendTest: vi.fn(),
  recipients: vi.fn(),
  privateView: vi.fn(),
  invitees: vi.fn(),
  invite: vi.fn(),
  rotateLink: vi.fn(),
  invitePreview: vi.fn(),
  duplicate: vi.fn(),
  openView: vi.fn(),
  unlockView: vi.fn(),
}));
vi.mock('./crm-api', () => ({ crmApi: m }));

afterEach(() => vi.clearAllMocks());

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname}</p>;
}

function renderAt(ui: ReactNode, path: string, initial: string, user: User | null = seller) {
  return render(
    <AuthContext.Provider
      value={{ user, status: user ? 'authenticated' : 'anonymous' } as unknown as AuthContextValue}
    >
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path={path} element={ui} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const seller = { id: 's1', fullName: 'Lan', role: 'seller' } as User;

const contact = (over: Partial<Contact> = {}): Contact => ({
  id: 'c1',
  userId: null,
  email: 'ha@example.com',
  fullName: 'Đỗ Thu Hà',
  phone: null,
  source: 'purchase',
  status: 'active',
  tags: ['vip'],
  notes: null,
  totalOrders: 2,
  totalSpent: 12_000_000,
  lastOrderAt: '2026-12-01T00:00:00.000Z',
  createdAt: '2026-10-01T00:00:00.000Z',
  segments: [],
  ...over,
});

describe('csv', () => {
  it('đọc theo tiêu đề tiếng Việt, ngoặc kép, nhãn | và bỏ dòng hỏng / trùng', () => {
    const r = toImportRows(
      '﻿Họ tên;Email;SĐT;Nhãn\n"Hà, Đỗ";HA@Example.com;0912 345 678;vip|sơn mài\nKhông email;;;\nTrùng;ha@example.com;;\nAn;an@x.vn;abc;',
    );
    expect(r.rows).toEqual([
      {
        email: 'ha@example.com',
        fullName: 'Hà, Đỗ',
        phone: '0912 345 678',
        tags: ['vip', 'sơn mài'],
      },
      { email: 'an@x.vn', fullName: 'An' },
    ]);
    expect(r.skipped).toBe(2);
  });

  it('không có tiêu đề: cột chứa email là email, cột sau là tên', () => {
    expect(toImportRows('a@b.vn,Anh A\nc@d.vn').rows).toEqual([
      { email: 'a@b.vn', fullName: 'Anh A' },
      { email: 'c@d.vn' },
    ]);
  });
});

describe('labels', () => {
  it('mô tả điều kiện, tỉ lệ, tách nhãn', () => {
    expect(ruleText({ field: 'total_spent', op: 'gte', value: 5_000_000 }, (n) => `${n}đ`)).toBe(
      'Tổng chi tiêu từ 5000000đ',
    );
    expect(ruleText({ field: 'last_order_days', op: 'lte', value: 30 }, String)).toBe(
      'Lần mua gần nhất trong vòng 30 ngày',
    );
    expect(rate(1, 3)).toBe('33.3%');
    expect(rate(0, 0)).toBe('—');
    expect(splitTags(' VIP, vip ,Sơn  mài,')).toEqual(['vip', 'sơn mài']);
  });
});

describe('ContactsPage', () => {
  const page = (items: Contact[]) => ({
    items,
    total: items.length,
    page: 1,
    pageSize: 20,
    stats: { total: items.length, active: items.length, customers: 1, revenue: 12_000_000 },
  });

  it('bảng kiểu Guest list; chọn khách => thanh "đã chọn" thay tab, gắn nhãn hàng loạt', async () => {
    m.segments.mockResolvedValue([]);
    m.tags.mockResolvedValue(['vip']);
    m.contacts.mockResolvedValue(
      page([contact(), contact({ id: 'c2', email: 'an@x.vn', fullName: null, tags: [] })]),
    );
    m.bulk.mockResolvedValue({ affected: 1 });
    renderAt(<ContactsPage />, '/studio/contacts', '/studio/contacts');

    const table = await screen.findByRole('table', { name: 'Danh bạ' });
    expect(within(table).getByText('Đỗ Thu Hà')).toBeInTheDocument();
    expect(within(table).getByText('an@x.vn')).toBeInTheDocument();
    expect(within(table).getAllByText('12.000.000 ₫')).toHaveLength(2);
    expect(screen.getByRole('tab', { name: 'Khách (2)' })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(screen.getByLabelText('Chọn Đỗ Thu Hà'));
    const bar = screen.getByRole('region', { name: 'Thao tác với dòng đã chọn' });
    expect(bar).toHaveTextContent('1 đã chọn');
    expect(screen.queryByRole('tab', { name: /Khách/ })).not.toBeInTheDocument();
    await userEvent.click(within(bar).getByRole('button', { name: /Gắn nhãn/ }));
    await userEvent.type(within(bar).getByLabelText('Nhãn'), 'Khách Quen');
    await userEvent.click(within(bar).getByRole('button', { name: 'Áp dụng' }));
    await waitFor(() => expect(m.bulk).toHaveBeenCalledWith(['c1'], 'add_tag', 'khách quen'));
  });

  it('tìm kiếm, lọc trong "Bộ lọc", sắp xếp bằng tiêu đề cột', async () => {
    m.segments.mockResolvedValue([]);
    m.tags.mockResolvedValue(['vip']);
    m.contacts.mockResolvedValue(page([]));
    renderAt(<ContactsPage />, '/studio/contacts', '/studio/contacts');
    expect(await screen.findByText('Danh bạ còn trống')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Tìm theo tên, email, SĐT'), 'hà');
    await waitFor(() =>
      expect(m.contacts).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'hà', page: 1 }),
        expect.anything(),
      ),
    );
    expect(await screen.findByText('Không có khách phù hợp')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Bộ lọc' }));
    const panel = screen.getByRole('dialog', { name: 'Bộ lọc' });
    await userEvent.selectOptions(within(panel).getByLabelText('Nhãn'), 'vip');
    await userEvent.click(within(panel).getByRole('button', { name: 'Áp dụng' }));
    await waitFor(() =>
      expect(m.contacts).toHaveBeenLastCalledWith(
        expect.objectContaining({ tag: 'vip' }),
        expect.anything(),
      ),
    );
    expect(screen.getByRole('button', { name: 'Bộ lọc (1)' })).toBeInTheDocument();
  });

  it('tab Nhóm khách: nút đầu trang đổi thành "Tạo nhóm"', async () => {
    m.segments.mockResolvedValue([
      {
        id: 'g1',
        name: 'Khách VIP',
        type: 'static',
        rules: null,
        memberCount: 3,
        lastComputedAt: null,
        createdAt: '',
      },
    ]);
    m.tags.mockResolvedValue([]);
    m.contacts.mockResolvedValue(page([]));
    renderAt(<ContactsPage />, '/studio/contacts', '/studio/contacts?tab=segments');
    const table = await screen.findByRole('table', { name: 'Nhóm khách' });
    expect(within(table).getByText('Khách VIP')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tạo nhóm' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thêm khách' })).not.toBeInTheDocument();
  });
});

const campaign = (over: Partial<Campaign> = {}): Campaign => ({
  id: 'k1',
  name: 'Thu 2026',
  subject: 'Bộ sưu tập mới',
  body: 'Chào bạn',
  bodyHtml: '<p>Chào bạn</p>',
  status: 'draft',
  scheduledAt: null,
  sentAt: null,
  segments: [],
  recipientCount: 0,
  sentCount: 0,
  failedCount: 0,
  pendingCount: 0,
  openedCount: 0,
  clickedCount: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('CampaignPage', () => {
  it('nháp: thẻ "Quản lý" có Sửa / Gửi; sửa người nhận đếm lại; gửi ngay', async () => {
    m.campaign.mockResolvedValue(campaign());
    m.segments.mockResolvedValue([
      {
        id: 'g1',
        name: 'Khách VIP',
        type: 'static',
        rules: null,
        memberCount: 3,
        lastComputedAt: null,
        createdAt: '',
      },
    ]);
    m.audience.mockImplementation((ids: string[]) =>
      Promise.resolve({ count: ids.length ? 3 : 10 }),
    );
    m.saveCampaign.mockResolvedValue(
      campaign({ segments: [{ id: 'g1', name: 'Khách VIP', memberCount: 3 }] }),
    );
    m.schedule.mockResolvedValue(
      campaign({
        status: 'scheduled',
        scheduledAt: '2026-12-10T01:00:00.000Z',
        segments: [{ id: 'g1', name: 'Khách VIP', memberCount: 3 }],
      }),
    );
    renderAt(<CampaignPage />, '/studio/campaigns/:id', '/studio/campaigns/k1');

    expect(await screen.findByRole('heading', { name: 'Thu 2026' })).toBeInTheDocument();
    expect(screen.getByText('Gửi tới Tất cả khách')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Sửa/ }));
    const form = await screen.findByRole('dialog', { name: 'Sửa chiến dịch' });
    expect(await within(form).findByText('10')).toBeInTheDocument();
    await userEvent.click(within(form).getByLabelText('Tìm nhóm khách'));
    await userEvent.click(within(form).getByRole('checkbox', { name: /Khách VIP/ }));
    await waitFor(() => expect(m.audience).toHaveBeenLastCalledWith(['g1'], expect.anything()));
    expect(await within(form).findByText('3')).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(m.saveCampaign).toHaveBeenCalledWith(
        'k1',
        expect.objectContaining({ segmentIds: ['g1'] }),
      ),
    );
    expect(await screen.findByText('Gửi tới Khách VIP')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Gửi$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Gửi chiến dịch' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gửi ngay' }));
    await waitFor(() => expect(m.schedule).toHaveBeenCalledWith('k1', null));
    expect(await screen.findByText(/Sẽ gửi lúc/)).toBeInTheDocument();
    expect(m.recipients).not.toHaveBeenCalled();
  });

  it('đã gửi: thẻ "Kết quả" có tỉ lệ mở / click, bảng người nhận', async () => {
    m.campaign.mockResolvedValue(
      campaign({
        status: 'sent',
        sentAt: '2026-12-02T00:00:00.000Z',
        recipientCount: 4,
        sentCount: 4,
        openedCount: 2,
        clickedCount: 1,
      }),
    );
    m.recipients.mockResolvedValue({
      items: [
        {
          id: 'r1',
          contactId: 'c1',
          email: 'ha@example.com',
          fullName: 'Đỗ Thu Hà',
          status: 'sent',
          sentAt: '2026-12-02T00:00:00.000Z',
          openedAt: '2026-12-02T01:00:00.000Z',
          clickedAt: null,
          error: null,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
    });
    renderAt(<CampaignPage />, '/studio/campaigns/:id', '/studio/campaigns/k1');
    expect(await screen.findByText('50%')).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Người nhận' })).toHaveTextContent('Đỗ Thu Hà');
    expect(screen.queryByRole('button', { name: /Sửa/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nhân bản thành nháp mới' })).toBeInTheDocument();
  });
});

const view = (over: Partial<PrivateView> = {}): PrivateView => ({
  id: 'v1',
  title: 'Xem trước mùa thu',
  description: null,
  url: 'http://localhost:5173/pv/tok123',
  status: 'active',
  expiresAt: null,
  maxViews: null,
  viewCount: 3,
  showPrices: true,
  allowPurchase: true,
  hasPassword: false,
  artworks: [
    {
      artworkId: 'a1',
      title: 'Sen hồng',
      coverImageUrl: null,
      price: 5_000_000,
      status: 'published',
      note: null,
      purchasable: true,
    },
  ],
  inviteeCount: 0,
  viewedInviteeCount: 0,
  createdAt: '',
  updatedAt: '',
  ...over,
});

describe('PrivateViewPage', () => {
  it('modal mời (Figma): dropdown chọn nhóm / khách, thêm email mới, tổng người nhận, gửi', async () => {
    m.privateView.mockResolvedValue(view());
    m.invitees.mockResolvedValue([]);
    m.segments.mockResolvedValue([
      {
        id: 'g1',
        name: 'Khách VIP',
        type: 'static',
        rules: null,
        memberCount: 120,
        lastComputedAt: null,
        createdAt: '',
      },
    ]);
    m.contacts.mockResolvedValue({
      items: [contact()],
      total: 1,
      page: 1,
      pageSize: 50,
      stats: { total: 1, active: 1, customers: 1, revenue: 0 },
    });
    m.invite.mockResolvedValue({ invited: 2, emailed: 2, invitees: [] });
    m.invitePreview.mockResolvedValue({ subject: 'Lời mời xem riêng: X', html: '<p>ARTIUM</p>' });
    renderAt(<PrivateViewPage />, '/studio/private-views/:id', '/studio/private-views/v1');

    expect(await screen.findByRole('heading', { name: 'Xem trước mùa thu' })).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'http://localhost:5173/pv/tok123' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Mời/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Mời khách xem riêng' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Tổng người nhận: 0 khách');

    const input = within(dialog).getByLabelText('Tìm khách');
    await userEvent.click(input);
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: /Khách VIP/ }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Đỗ Thu Hà/ }));
    await userEvent.type(input, 'Ban@Moi.vn');
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Thêm “ban@moi.vn”' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('Tổng người nhận: ~122 khách');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Xem trước email' }));
    const preview = await screen.findByRole('dialog', { name: 'Xem trước email' });
    expect(preview).toHaveTextContent('Lời mời xem riêng: X');
    await userEvent.click(within(preview).getByText('Đóng', { selector: 'button' }));

    await userEvent.click(within(dialog).getByRole('button', { name: 'Gửi' }));
    await waitFor(() =>
      expect(m.invite).toHaveBeenCalledWith('v1', {
        contactIds: ['c1'],
        segmentIds: ['g1'],
        emails: ['ban@moi.vn'],
      }),
    );
  });
});

describe('PublicPrivateViewPage', () => {
  it('có mật khẩu: hỏi mật khẩu, sai báo lỗi, đúng thì hiện tác phẩm', async () => {
    m.openView.mockResolvedValue({ locked: true, title: 'Xem trước', sellerName: 'Lan' });
    m.unlockView
      .mockRejectedValueOnce(new ApiError(401, 'Mật khẩu không đúng'))
      .mockResolvedValueOnce({
        locked: false,
        title: 'Xem trước',
        description: 'Chỉ dành cho bạn',
        sellerName: 'Lan',
        sellerSlug: 'lan',
        expiresAt: null,
        showPrices: true,
        artworks: view().artworks,
      });
    renderAt(<PublicPrivateViewPage />, '/pv/:token', '/pv/tok123?i=inv1', null);
    expect(await screen.findByText('Lan mời bạn xem riêng')).toBeInTheDocument();
    expect(m.openView).toHaveBeenCalledWith('tok123', 'inv1', expect.anything());
    await userEvent.type(screen.getByLabelText('Mật khẩu'), 'sai');
    await userEvent.click(screen.getByRole('button', { name: 'Xem bộ sưu tập' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Mật khẩu không đúng');
    await userEvent.click(screen.getByRole('button', { name: 'Xem bộ sưu tập' }));
    expect(await screen.findByText('Sen hồng')).toBeInTheDocument();
    expect(screen.getByText('5.000.000 ₫')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Xem & mua/ })).toHaveAttribute('href', '/artworks/a1');
  });

  it('hết hạn / thu hồi: báo rõ', async () => {
    m.openView.mockRejectedValue(new ApiError(410, 'Phòng xem đã hết hạn'));
    renderAt(<PublicPrivateViewPage />, '/pv/:token', '/pv/tok123', null);
    expect(await screen.findByText('Phòng xem đã hết hạn')).toBeInTheDocument();
  });
});
