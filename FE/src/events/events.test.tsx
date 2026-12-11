import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import { ApiError } from '../lib/api';
import type { User } from '../lib/types';
import { resolveNotificationPath } from '../social/notifications/notification-route';
import type { NotificationItem } from '../social/types';
import { EventDetailPage } from './EventDetailPage';
import { EventGuestsPage } from './EventGuestsPage';
import { EventRsvpPage } from './EventRsvpPage';
import { EventsPage } from './EventsPage';
import { formatRange, formatShort } from './labels';
import type { EventDetail, EventInvite, EventSummary, Invitation } from './types';

const m = vi.hoisted(() => ({
  mine: vi.fn(),
  update: vi.fn(),
  cancel: vi.fn(),
  remove: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  register: vi.fn(),
  unregister: vi.fn(),
  myRegistrations: vi.fn(),
  create: vi.fn(),
  publish: vi.fn(),
  registrations: vi.fn(),
  invites: vi.fn(),
  sendInvites: vi.fn(),
  invitePreview: vi.fn(),
  resendInvite: vi.fn(),
  revokeInvite: vi.fn(),
  invitation: vi.fn(),
  rsvp: vi.fn(),
}));
const crm = vi.hoisted(() => ({
  contacts: vi.fn(),
  segments: vi.fn(),
  resolveAudience: vi.fn(),
}));

vi.mock('./events-api', () => ({ eventsApi: m }));
vi.mock('../crm/crm-api', () => ({ crmApi: crm }));

afterEach(() => vi.clearAllMocks());

const userOf = (role: User['role']) => ({ id: 'u1', fullName: 'Người Xem', role }) as User;

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname}</p>;
}

function renderAt(ui: ReactNode, path: string, initial: string, role: User['role'] = 'collector') {
  return render(
    <AuthContext.Provider
      value={{ user: userOf(role), status: 'authenticated' } as unknown as AuthContextValue}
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

const summary = (over: Partial<EventSummary> = {}): EventSummary => ({
  id: 'e1',
  title: 'Workshop vẽ lụa',
  type: 'workshop',
  status: 'published',
  visibility: 'public',
  phase: 'upcoming',
  startsAt: '2026-12-20T02:00:00.000Z',
  endsAt: '2026-12-20T05:00:00.000Z',
  timezone: 'Asia/Ho_Chi_Minh',
  location: { mode: 'offline', venue: 'Xưởng Lan', address: '45 Phan Đình Phùng' },
  coverImageUrl: null,
  capacity: 8,
  registeredCount: 7,
  seatsLeft: 1,
  waitlistCount: 0,
  registrationOpen: true,
  registrationDeadline: null,
  organizer: { id: 'a1', fullName: 'Nguyễn Thị Lan', avatarUrl: null, sellerSlug: 'lan' },
  ...over,
});

const detail = (over: Partial<EventDetail> = {}): EventDetail => ({
  ...summary(),
  description: 'Thực hành vẽ sen',
  publishedAt: '2026-12-01T00:00:00.000Z',
  cancelledAt: null,
  artworks: [{ id: 'w1', title: 'Sen hồng', coverImageUrl: null, isFeatured: true }],
  myRegistration: null,
  isOrganizer: false,
  guestStats: { going: 5, maybe: 2, invited: 9 },
  ...over,
});

const noInvites = () => ({
  ...page([]),
  stats: { invited: 0, pending: 0, going: 0, maybe: 0, notGoing: 0, failed: 0 },
});

const page = <T,>(items: T[]) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 12,
  totalPages: 1,
});

describe('Định dạng thời gian', () => {
  it('cùng ngày ghi giờ bắt đầu – kết thúc; nhiều ngày ghi khoảng ngày (giờ Việt Nam)', () => {
    expect(formatRange('2026-12-20T02:00:00.000Z', '2026-12-20T05:00:00.000Z')).toBe(
      'Chủ Nhật, 20/12/2026 · 09:00 – 12:00',
    );
    expect(formatRange('2026-12-13T10:00:00.000Z', '2026-12-16T14:00:00.000Z')).toBe(
      '13/12 17:00 – 16/12/2026 21:00',
    );
    expect(formatShort('2026-12-13T10:00:00.000Z', '2026-12-16T14:00:00.000Z')).toBe(
      '13/12 – 16/12 · từ 17:00',
    );
  });
});

describe('Trang sự kiện', () => {
  it('nghệ sĩ: thẻ "Sự kiện của bạn" trống có nút tạo → mở modal; người xem không thấy thẻ này', async () => {
    m.mine.mockResolvedValue({
      ...page([]),
      counts: { draft: 0, published: 0, cancelled: 0, completed: 0 },
    });
    m.list.mockResolvedValue(page([summary()]));
    const { unmount } = renderAt(<EventsPage />, '/events', '/events', 'seller');
    expect(await screen.findByText('Chưa có sự kiện nào')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Tạo sự kiện/ }));
    expect(screen.getByRole('dialog', { name: 'Tạo sự kiện' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();

    renderAt(<EventsPage />, '/events', '/events', 'collector');
    expect(await screen.findByText('Workshop vẽ lụa')).toBeInTheDocument();
    expect(screen.queryByText('Sự kiện của bạn')).not.toBeInTheDocument();
    expect(m.mine).toHaveBeenCalledTimes(1);
  });

  it('sự kiện của bạn: thẻ có nút Khách, Chia sẻ và menu ⋯ (hủy cần xác nhận)', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    m.mine.mockResolvedValue({
      ...page([summary({ id: 'mine1', title: 'Khai mạc Mùa sen' })]),
      counts: { draft: 0, published: 1, cancelled: 0, completed: 0 },
    });
    m.list.mockResolvedValue(page([]));
    m.cancel.mockResolvedValue(detail({ id: 'mine1', status: 'cancelled' }));
    renderAt(<EventsPage />, '/events', '/events', 'seller');
    const card = (await screen.findByText('Khai mạc Mùa sen')).closest('article')!;
    expect(within(card).getByRole('link', { name: /Khách/ })).toHaveAttribute(
      'href',
      '/events/mine1/guests',
    );
    expect(within(card).getByText('Th12')).toBeInTheDocument();
    expect(within(card).getByText('20')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: /Tùy chọn sự kiện/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Hủy sự kiện/ }));
    expect(m.cancel).toHaveBeenCalledWith('mine1');
    await waitFor(() => expect(m.mine).toHaveBeenCalledTimes(2));
  });

  it('khám phá: lọc thời gian / loại / tìm kiếm gọi lại API; "Tôi đã đăng ký" hiện vị trí chờ', async () => {
    m.list.mockResolvedValue(page([summary()]));
    m.myRegistrations.mockResolvedValue(
      page([
        {
          event: summary({ id: 'e2', title: 'Khai mạc' }),
          registration: {
            id: 'r1',
            status: 'waitlisted',
            guestCount: 2,
            waitlistPosition: 3,
            checkedInAt: null,
            createdAt: '2026-12-01T00:00:00.000Z',
          },
        },
      ]),
    );
    renderAt(<EventsPage />, '/events', '/events');
    expect(await screen.findByText('Workshop vẽ lụa')).toBeInTheDocument();
    expect(screen.getByText(/Workshop · 45 Phan Đình Phùng/)).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Loại sự kiện'), 'workshop');
    await waitFor(() =>
      expect(m.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'workshop', when: 'upcoming' }),
        expect.anything(),
      ),
    );
    await userEvent.type(screen.getByLabelText('Tìm sự kiện'), 'lụa');
    await waitFor(() =>
      expect(m.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'lụa' }),
        expect.anything(),
      ),
    );
    await userEvent.selectOptions(screen.getByLabelText('Thời gian'), 'past');
    await waitFor(() =>
      expect(m.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ when: 'past' }),
        expect.anything(),
      ),
    );
    await userEvent.selectOptions(screen.getByLabelText('Thời gian'), 'mine');
    expect(await screen.findByText('Chờ chỗ · vị trí 3')).toBeInTheDocument();
  });

  it('chi tiết: đăng ký với số người đã chọn; hết chỗ thì nút đổi thành vào danh sách chờ', async () => {
    m.get.mockResolvedValue(detail());
    m.register.mockResolvedValue(
      detail({
        registeredCount: 8,
        seatsLeft: 0,
        myRegistration: {
          id: 'r1',
          status: 'registered',
          guestCount: 1,
          waitlistPosition: null,
          checkedInAt: null,
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      }),
    );
    renderAt(<EventDetailPage />, '/events/:id', '/events/e1');
    expect(await screen.findByRole('heading', { name: 'Workshop vẽ lụa' })).toBeInTheDocument();
    expect(screen.getByText('Nổi bật')).toBeInTheDocument();
    expect(screen.getByText('Sắp diễn ra')).toBeInTheDocument();
    expect(screen.getByText('09:00 – 12:00')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Số người tham dự'), '2');
    expect(screen.getByRole('button', { name: 'Vào danh sách chờ' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Số người tham dự'), '1');
    await userEvent.click(screen.getByRole('button', { name: 'Đăng ký tham dự' }));
    expect(m.register).toHaveBeenCalledWith('e1', 1);
    expect(await screen.findByText(/Bạn đã đăng ký · 1 người/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Thêm vào Google Calendar' })).toBeInTheDocument();
  });

  it('chi tiết: đang chờ hiện vị trí; rời danh sách chờ cần xác nhận', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    m.get.mockResolvedValue(
      detail({
        seatsLeft: 0,
        waitlistCount: 2,
        myRegistration: {
          id: 'r1',
          status: 'waitlisted',
          guestCount: 2,
          waitlistPosition: 2,
          checkedInAt: null,
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      }),
    );
    m.unregister.mockResolvedValue(detail());
    renderAt(<EventDetailPage />, '/events/:id', '/events/e1');
    expect(await screen.findByText('#2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Rời danh sách chờ' }));
    expect(m.unregister).toHaveBeenCalledWith('e1');
    expect(await screen.findByRole('button', { name: 'Đăng ký tham dự' })).toBeInTheDocument();
  });

  it('chi tiết: online chưa có chỗ thì không có link; sự kiện hủy không cho đăng ký; 404 báo không tồn tại', async () => {
    m.get.mockResolvedValueOnce(
      detail({ type: 'online', location: { mode: 'online', url: null }, status: 'cancelled' }),
    );
    const { unmount } = renderAt(<EventDetailPage />, '/events/:id', '/events/e1');
    expect(await screen.findByText('(Link tham gia hiện sau khi bạn có chỗ)')).toBeInTheDocument();
    expect(screen.getByText('Sự kiện đã bị hủy.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đăng ký tham dự' })).not.toBeInTheDocument();
    unmount();

    m.get.mockRejectedValueOnce(new ApiError(404, 'Không tìm thấy sự kiện'));
    renderAt(<EventDetailPage />, '/events/:id', '/events/e1');
    expect(
      await screen.findByText('Sự kiện không tồn tại hoặc chưa được công bố.'),
    ).toBeInTheDocument();
  });

  it('người tổ chức: thẻ Quản lý có Sửa (mở modal sửa, lưu gọi update) và link Khách', async () => {
    m.get.mockResolvedValue(detail({ isOrganizer: true }));
    m.update.mockResolvedValue(detail({ isOrganizer: true, title: 'Workshop lụa (đổi tên)' }));
    renderAt(<EventDetailPage />, '/events/:id', '/events/e1', 'seller');
    expect(await screen.findByRole('heading', { name: 'Quản lý' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem tất cả' })).toHaveAttribute(
      'href',
      '/events/e1/guests',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Sửa sự kiện' }));
    const dialog = screen.getByRole('dialog', { name: 'Sửa sự kiện' });
    const title = within(dialog).getByLabelText(/Tên sự kiện/);
    expect(title).toHaveValue('Workshop vẽ lụa');
    await userEvent.clear(title);
    await userEvent.type(title, 'Workshop lụa (đổi tên)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(m.update).toHaveBeenCalledWith(
        'e1',
        expect.objectContaining({ title: 'Workshop lụa (đổi tên)', capacity: 8 }),
      ),
    );
    expect(
      await screen.findByRole('heading', { name: 'Workshop lụa (đổi tên)' }),
    ).toBeInTheDocument();
  });
});

describe('Modal tạo sự kiện', () => {
  it('nút Tạo chỉ bật khi đủ trường bắt buộc; kiểm tra giờ; tạo xong đăng luôn rồi mở trang sự kiện', async () => {
    m.mine.mockResolvedValue({
      ...page([]),
      counts: { draft: 0, published: 0, cancelled: 0, completed: 0 },
    });
    m.list.mockResolvedValue(page([]));
    m.create.mockResolvedValue(detail({ id: 'new1', status: 'draft' }));
    m.publish.mockResolvedValue(detail({ id: 'new1' }));
    renderAt(<EventsPage />, '/events', '/events?create=1', 'seller');
    const dialog = await screen.findByRole('dialog', { name: 'Tạo sự kiện' });
    const create = within(dialog).getByRole('button', { name: 'Tạo' });
    expect(create).toBeDisabled();

    await userEvent.type(within(dialog).getByLabelText(/Tên sự kiện/), 'Talk ánh sáng');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Loại/), 'online');
    await userEvent.type(within(dialog).getByLabelText(/Ngày bắt đầu/), '2026-12-20');
    await userEvent.type(within(dialog).getByLabelText(/Giờ bắt đầu/), '20:00');
    await userEvent.type(within(dialog).getByLabelText(/Giờ kết thúc/), '19:00');
    expect(create).toBeEnabled();
    await userEvent.click(create);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Thời gian kết thúc phải sau',
    );
    expect(m.create).not.toHaveBeenCalled();

    await userEvent.clear(within(dialog).getByLabelText(/Giờ kết thúc/));
    await userEvent.type(within(dialog).getByLabelText(/Giờ kết thúc/), '21:30');
    await userEvent.type(within(dialog).getByLabelText('Link tham gia'), 'https://meet.example/x');
    await userEvent.click(create);

    await waitFor(() => expect(m.publish).toHaveBeenCalledWith('new1'));
    expect(m.create.mock.calls[0][0]).toMatchObject({
      title: 'Talk ánh sáng',
      type: 'online',
      location: { mode: 'online', url: 'https://meet.example/x' },
      capacity: null,
      visibility: 'public',
      startsAt: new Date('2026-12-20T20:00').toISOString(),
      endsAt: new Date('2026-12-20T21:30').toISOString(),
    });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/events/new1'));
  });
});

describe('Danh sách khách', () => {
  it('tab có số lượng; đổi tab gọi lại API; dòng chờ hiện vị trí', async () => {
    m.get.mockResolvedValue(detail({ isOrganizer: true }));
    const reg = (over: object) => ({
      id: 'r1',
      user: { id: 'u2', fullName: 'Lê An', avatarUrl: null, sellerSlug: null },
      guestName: null,
      guestEmail: null,
      guestCount: 2,
      status: 'registered',
      source: 'online',
      waitlistPosition: null,
      checkedInAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      ...over,
    });
    const stats = { seats: 7, registered: 3, waitlisted: 1, cancelled: 0 };
    m.registrations.mockImplementation((_id: string, status: string) =>
      Promise.resolve({
        ...page(
          status === 'waitlisted'
            ? [
                reg({
                  id: 'r2',
                  status: 'waitlisted',
                  waitlistPosition: 1,
                  user: { id: 'u3', fullName: 'Trần Bình', avatarUrl: null, sellerSlug: null },
                }),
              ]
            : [reg({})],
        ),
        stats,
      }),
    );
    m.invites.mockResolvedValue(noInvites());
    renderAt(<EventGuestsPage />, '/events/:id/guests', '/events/e1/guests', 'seller');
    expect(await screen.findByRole('tab', { name: 'Tham dự (3)' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByText('Lê An')).toBeInTheDocument();
    expect(screen.getByText(/7 \/ 8 chỗ đã giữ/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Chờ chỗ (1)' }));
    const row = (await screen.findByText('Trần Bình')).closest('[role="row"]')!;
    expect(within(row as HTMLElement).getByText('#1')).toBeInTheDocument();
    expect(m.registrations).toHaveBeenLastCalledWith('e1', 'waitlisted', 1, expect.anything());
  });
});

describe('Mời vào sự kiện', () => {
  const inv = (over: Partial<EventInvite>): EventInvite => ({
    id: 'i1',
    email: 'an@khach.vn',
    name: 'Lê An',
    user: { id: 'u2', fullName: 'Lê An', avatarUrl: null, sellerSlug: null },
    rsvp: 'going',
    delivery: 'sent',
    deliveryError: null,
    invitedAt: '2026-12-01T00:00:00.000Z',
    lastSentAt: '2026-12-01T00:00:00.000Z',
    respondedAt: null,
    ...over,
  });

  it('chi tiết: ô Khách theo Figma (Tham dự / Có thể / Đã mời)', async () => {
    m.get.mockResolvedValue(detail());
    renderAt(<EventDetailPage />, '/events/:id', '/events/e1');
    expect(await screen.findByText('Có thể')).toBeInTheDocument();
    expect(screen.getByText('9')).toBeInTheDocument();
    expect(screen.getByText('Đã mời')).toBeInTheDocument();
    // Người xem không có nút Mời
    expect(screen.queryByRole('button', { name: 'Mời' })).not.toBeInTheDocument();
  });

  it('người tổ chức: Mời → chọn khách trong danh bạ + nhập email → gửi lời mời', async () => {
    m.get.mockResolvedValue(detail({ isOrganizer: true }));
    crm.contacts.mockResolvedValue({
      ...page([
        {
          id: 'c1',
          email: 'binh@khach.vn',
          fullName: 'Trần Bình',
          status: 'active',
        },
      ]),
      total: 1,
    });
    crm.segments.mockResolvedValue([]);
    crm.resolveAudience.mockResolvedValue({
      recipients: [{ contactId: 'c1', email: 'binh@khach.vn', name: 'Trần Bình' }],
      total: 1,
    });
    m.sendInvites.mockResolvedValue({ invited: 2, skipped: 0, failed: 0 });
    renderAt(<EventDetailPage />, '/events/:id', '/events/e1', 'seller');
    await userEvent.click(await screen.findByRole('button', { name: 'Mời' }));
    const dialog = screen.getByRole('dialog', { name: 'Mời khách tham dự' });
    const box = within(dialog).getByRole('searchbox', { name: 'Tìm khách' });
    await userEvent.click(box);
    await userEvent.click(await within(dialog).findByText('Trần Bình'));
    await userEvent.type(box, 'moi@khach.vn');
    await userEvent.click(await within(dialog).findByText('Thêm “moi@khach.vn”'));
    expect(within(dialog).getByRole('status')).toHaveTextContent('Tổng người nhận: 2 khách');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gửi' }));
    await waitFor(() =>
      expect(m.sendInvites).toHaveBeenCalledWith('e1', [
        { email: 'binh@khach.vn', name: 'Trần Bình' },
        { email: 'moi@khach.vn' },
      ]),
    );
    expect(crm.resolveAudience).toHaveBeenCalledWith({ contactIds: ['c1'], segmentIds: [] });
    expect(await screen.findByText('Đã gửi 2 lời mời.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('danh sách khách: tab Đã mời hiện Trên Artium? và phản hồi; gửi lại / thu hồi', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    m.get.mockResolvedValue(detail({ isOrganizer: true }));
    m.registrations.mockResolvedValue({
      ...page([]),
      stats: { seats: 0, registered: 0, waitlisted: 0, cancelled: 0 },
    });
    m.invites.mockResolvedValue({
      ...page([
        inv({}),
        inv({ id: 'i2', email: 'x@khach.vn', name: null, user: null, rsvp: 'pending' }),
        inv({
          id: 'i3',
          email: 'loi@khach.vn',
          name: 'Lỗi',
          user: null,
          rsvp: 'pending',
          delivery: 'failed',
        }),
        inv({ id: 'i4', email: 'maybe@khach.vn', name: 'Mai', rsvp: 'maybe' }),
      ]),
      stats: { invited: 4, pending: 2, going: 1, maybe: 1, notGoing: 0, failed: 1 },
    });
    m.resendInvite.mockResolvedValue(inv({ id: 'i3' }));
    m.revokeInvite.mockResolvedValue(undefined);
    renderAt(<EventGuestsPage />, '/events/:id/guests', '/events/e1/guests', 'seller');
    expect(await screen.findByRole('tab', { name: 'Có thể (1)' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Đã mời (4)' }));
    const table = await screen.findByRole('table', { name: 'Danh sách đã mời' });
    const row = (email: string) =>
      within(table).getAllByText(email)[0].closest('[role="row"]') as HTMLElement;
    expect(within(row('an@khach.vn')).getByText('Có')).toBeInTheDocument();
    expect(within(row('an@khach.vn')).getByText('Tham dự')).toBeInTheDocument();
    expect(within(row('x@khach.vn')).getByText('Không')).toBeInTheDocument();
    expect(within(row('x@khach.vn')).getByText('Đã gửi email')).toBeInTheDocument();
    expect(within(row('loi@khach.vn')).getByText('Không gửi được')).toBeInTheDocument();
    expect(within(row('maybe@khach.vn')).getByText('Có thể')).toBeInTheDocument();

    await userEvent.click(
      within(row('loi@khach.vn')).getByRole('button', { name: 'Tùy chọn lời mời loi@khach.vn' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Gửi lại email/ }));
    await waitFor(() => expect(m.resendInvite).toHaveBeenCalledWith('e1', 'i3'));
    expect(await screen.findByText('Đã gửi lại lời mời tới loi@khach.vn.')).toBeInTheDocument();

    await userEvent.click(
      within(row('x@khach.vn')).getByRole('button', { name: 'Tùy chọn lời mời x@khach.vn' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Thu hồi/ }));
    await waitFor(() => expect(m.revokeInvite).toHaveBeenCalledWith('e1', 'i2'));

    await userEvent.click(screen.getByRole('tab', { name: 'Có thể (1)' }));
    await waitFor(() =>
      expect(m.invites).toHaveBeenLastCalledWith('e1', { rsvp: 'maybe', q: '' }, expect.anything()),
    );
  });

  const invitation = (over: Partial<Invitation> = {}): Invitation => ({
    event: detail(),
    invite: {
      email: 'an@khach.vn',
      name: 'Lê An',
      rsvp: 'pending',
      respondedAt: null,
      onArtium: false,
    },
    registration: null,
    ...over,
  });
  const renderAnon = (ui: ReactNode, path: string, initial: string) =>
    render(
      <AuthContext.Provider
        value={{ user: null, status: 'anonymous' } as unknown as AuthContextValue}
      >
        <MemoryRouter initialEntries={[initial]}>
          <Routes>
            <Route path={path} element={ui} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

  it('trang phản hồi (không cần đăng nhập): chọn số người rồi Tham dự', async () => {
    m.invitation.mockResolvedValue(invitation());
    m.rsvp.mockResolvedValue(
      invitation({
        invite: {
          email: 'an@khach.vn',
          name: 'Lê An',
          rsvp: 'going',
          respondedAt: '2026-12-02T00:00:00.000Z',
          onArtium: false,
        },
        registration: {
          id: 'r1',
          status: 'registered',
          guestCount: 1,
          waitlistPosition: null,
          checkedInAt: null,
          createdAt: '2026-12-02T00:00:00.000Z',
        },
      }),
    );
    renderAnon(<EventRsvpPage />, '/events/rsvp/:token', '/events/rsvp/tok123');
    expect(await screen.findByText(/Nguyễn Thị Lan mời bạn tham dự/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Workshop vẽ lụa' })).toBeInTheDocument();
    expect(m.invitation).toHaveBeenCalledWith('tok123', expect.anything());
    await userEvent.selectOptions(screen.getByLabelText('Phản hồi'), 'going');
    await waitFor(() => expect(m.rsvp).toHaveBeenCalledWith('tok123', 'going', 1));
    expect(await screen.findByText(/Bạn đã có chỗ · 1/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Thêm vào Google Calendar' })).toBeInTheDocument();
  });

  it('trang phản hồi: hết chỗ báo vào danh sách chờ; sự kiện hủy khóa phản hồi; link cũ báo hết hiệu lực', async () => {
    m.invitation.mockResolvedValueOnce(
      invitation({ event: detail({ seatsLeft: 1, registeredCount: 7 }) }),
    );
    const { unmount } = renderAnon(<EventRsvpPage />, '/events/rsvp/:token', '/events/rsvp/t1');
    await userEvent.selectOptions(await screen.findByLabelText('Số người tham dự'), '2');
    expect(screen.getByText(/Không đủ chỗ cho 2 người/)).toBeInTheDocument();
    unmount();

    m.invitation.mockResolvedValueOnce(
      invitation({ event: detail({ status: 'cancelled', registrationOpen: false }) }),
    );
    const second = renderAnon(<EventRsvpPage />, '/events/rsvp/:token', '/events/rsvp/t2');
    expect(await screen.findByText('Sự kiện đã bị hủy.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Phản hồi')).not.toBeInTheDocument();
    second.unmount();

    m.invitation.mockRejectedValueOnce(new ApiError(404, 'Không có'));
    renderAnon(<EventRsvpPage />, '/events/rsvp/:token', '/events/rsvp/t3');
    expect(await screen.findByText('Lời mời không còn hiệu lực')).toBeInTheDocument();
  });
});

describe('Thông báo sự kiện', () => {
  const n = (type: string): NotificationItem => ({
    id: 'n1',
    type,
    targetType: 'event',
    targetId: 'e9',
    title: '',
    body: null,
    data: { eventId: 'e9' },
    actor: null,
    readAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
  });
  it('mở trang sự kiện; báo có người đăng ký mở danh sách khách', () => {
    expect(resolveNotificationPath(n('event.promoted'))).toBe('/events/e9');
    expect(resolveNotificationPath(n('followed_artist.event.published'))).toBe('/events/e9');
    expect(resolveNotificationPath(n('organizer.event.registered'))).toBe('/events/e9/guests');
  });
});
