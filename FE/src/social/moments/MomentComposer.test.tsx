import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../auth/auth-context';
import type { User } from '../../lib/types';
import { MomentComposer } from './MomentComposer';

const mocks = vi.hoisted(() => ({
  uploadTicket: vi.fn(),
  create: vi.fn(),
  upload: vi.fn(),
  listMine: vi.fn(),
  duration: vi.fn(),
}));

vi.mock('../social-api', () => ({
  momentsApi: { uploadTicket: mocks.uploadTicket, create: mocks.create },
}));
vi.mock('../../artworks/artworks-api', () => ({
  artworksApi: { listMine: mocks.listMine },
  uploadToCloudinary: mocks.upload,
}));
vi.mock('./moment-media', async (orig) => ({
  ...(await orig<typeof import('./moment-media')>()),
  readVideoDuration: mocks.duration,
}));

const seller = { id: 'u1', fullName: 'Lan', role: 'seller' } as User;
const ticket = {
  resourceType: 'image',
  uploadUrl: 'https://api.cloudinary.com/v1_1/x/image/upload',
  maxBytes: 10 * 1024 * 1024,
  maxDurationSec: null,
  items: [{ publicId: 'artium/moments/u1/a', timestamp: 1, signature: 's' }],
};
const artworks = Array.from({ length: 6 }, (_, i) => ({
  id: `a${i}`,
  title: `Tác phẩm ${i}`,
  coverImage: null,
}));

function setup(user: User = seller) {
  const onCreated = vi.fn();
  const onClose = vi.fn();
  render(
    <AuthContext.Provider value={{ user } as unknown as AuthContextValue}>
      <MomentComposer onClose={onClose} onCreated={onCreated} />
    </AuthContext.Provider>,
  );
  return { onCreated, onClose };
}

const pick = (name: string, type: string, size = 1000) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return userEvent.upload(screen.getByTestId('moment-file'), f, { applyAccept: false });
};

describe('MomentComposer', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
    mocks.uploadTicket.mockResolvedValue(ticket);
    mocks.upload.mockResolvedValue({
      publicId: 'artium/moments/u1/a',
      version: 5,
      signature: 'sig',
    });
    mocks.create.mockResolvedValue({ id: 'm1' });
    mocks.listMine.mockResolvedValue({ items: artworks });
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('nút Đăng bị khóa khi chưa chọn tệp', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Đăng moment' })).toBeDisabled();
  });

  it('chặn tệp sai loại và tệp quá dung lượng', async () => {
    setup();
    await pick('a.pdf', 'application/pdf');
    expect(screen.getByRole('alert')).toHaveTextContent(/Chỉ nhận ảnh/);
    await pick('a.png', 'image/png', 11 * 1024 * 1024);
    expect(screen.getByRole('alert')).toHaveTextContent('Ảnh tối đa 10 MB');
    expect(screen.getByRole('button', { name: 'Đăng moment' })).toBeDisabled();
  });

  it('chặn video dài hơn 60 giây', async () => {
    mocks.duration.mockResolvedValueOnce(75);
    setup();
    await pick('clip.mp4', 'video/mp4');
    expect(await screen.findByRole('alert')).toHaveTextContent('Video dài hơn 60 giây');
    expect(screen.queryByLabelText('Video xem trước')).not.toBeInTheDocument();
  });

  it('video 30 giây: xem trước có thời lượng', async () => {
    mocks.duration.mockResolvedValueOnce(30);
    setup();
    await pick('clip.mp4', 'video/mp4');
    expect(await screen.findByLabelText('Video xem trước')).toBeInTheDocument();
    expect(screen.getByText('▶ 0:30')).toBeInTheDocument();
  });

  it('video 3 giây đăng được; trình duyệt không đọc được thời lượng thì vẫn cho đăng', async () => {
    mocks.duration.mockResolvedValueOnce(3.04);
    setup();
    await pick('ngan.mp4', 'video/mp4');
    expect(await screen.findByText('▶ 0:03')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đăng moment' })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Đổi tệp' }));
    mocks.duration.mockResolvedValueOnce(null);
    await pick('webm.webm', 'video/webm');
    expect(await screen.findByLabelText('Video xem trước')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('không cho gắn quá 5 tác phẩm', async () => {
    setup();
    await pick('a.jpg', 'image/jpeg');
    await userEvent.click(screen.getByRole('button', { name: 'Chọn tác phẩm đã đăng' }));
    const items = await screen.findAllByRole('button', { pressed: false, name: /Tác phẩm \d/ });
    for (const b of items.slice(0, 5)) await userEvent.click(b);
    expect(screen.getByText('(5/5)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tác phẩm 5' })).toBeDisabled();
  });

  it('đăng thành công: upload rồi gửi đúng dữ liệu', async () => {
    const { onCreated } = setup();
    await pick('a.jpg', 'image/jpeg');
    await userEvent.type(screen.getByLabelText('Chú thích'), '  Đang vẽ  ');
    await userEvent.click(screen.getByRole('button', { name: 'Chọn tác phẩm đã đăng' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Tác phẩm 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Đăng moment' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'm1' }));
    expect(mocks.uploadTicket).toHaveBeenCalledWith('image');
    expect(mocks.create).toHaveBeenCalledWith({
      media: { publicId: 'artium/moments/u1/a', version: 5, signature: 'sig', mediaType: 'image' },
      caption: 'Đang vẽ',
      artworkIds: ['a2'],
    });
  });

  it('upload lỗi: báo lỗi, giữ tệp và chú thích để thử lại', async () => {
    mocks.upload.mockRejectedValueOnce(new Error('Mất kết nối khi tải ảnh lên'));
    const { onCreated } = setup();
    await pick('a.jpg', 'image/jpeg');
    await userEvent.type(screen.getByLabelText('Chú thích'), 'Giữ lại nhé');
    await userEvent.click(screen.getByRole('button', { name: 'Đăng moment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không tải được tệp lên: Mất kết nối khi tải ảnh lên',
    );
    expect(screen.getByLabelText('Chú thích')).toHaveValue('Giữ lại nhé');
    expect(screen.getByAltText('Ảnh xem trước')).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Đăng moment' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
  });

  it('chú thích quá 500 ký tự thì không đăng được', async () => {
    setup();
    await pick('a.jpg', 'image/jpeg');
    const box = screen.getByLabelText('Chú thích');
    await userEvent.click(box);
    await userEvent.paste('a'.repeat(501));
    expect(screen.getByText('501/500')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đăng moment' })).toBeDisabled();
  });

  it('nhà sưu tầm không thấy phần gắn tác phẩm', async () => {
    setup({ ...seller, role: 'collector' } as User);
    await pick('a.jpg', 'image/jpeg');
    expect(screen.queryByRole('button', { name: 'Chọn tác phẩm đã đăng' })).not.toBeInTheDocument();
  });
});
