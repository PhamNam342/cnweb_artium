import type { AuthUser } from '@app/common';
import { NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { NotificationTypes } from './notification.entity';
import { NotificationsService, truncateSnippet } from './notifications.service';

describe('NotificationsService', () => {
  const user = { id: 'u-1' } as AuthUser;

  it('truncateSnippet rút gọn chuỗi dài và bỏ khoảng trắng thừa', () => {
    expect(truncateSnippet(null)).toBeNull();
    expect(truncateSnippet('   ')).toBeNull();
    expect(truncateSnippet('  xin   chào \n bạn  ')).toBe('xin chào bạn');
    expect(truncateSnippet('a'.repeat(15), 10)).toBe(`${'a'.repeat(9)}…`);
  });

  it('bỏ qua thông báo khi tự tương tác (actorId === userId)', async () => {
    const ds = {} as DataSource;
    const svc = new NotificationsService(ds);
    const query = jest.fn();
    const m = { query } as unknown as EntityManager;

    const created = await svc.create(m, {
      userId: 'u-1',
      actorId: 'u-1',
      type: NotificationTypes.ReactionCreated,
      targetType: 'artwork',
      targetId: 'a-1',
      title: 'Tự thích',
    });

    expect(created).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it('dùng ON CONFLICT DO NOTHING cho social.reaction.created và social.followed', async () => {
    const svc = new NotificationsService({} as DataSource);
    const query = jest.fn().mockResolvedValue([{ id: 'n-1' }]);
    const m = { query } as unknown as EntityManager;

    const created = await svc.create(m, {
      userId: 'u-1',
      actorId: 'u-2',
      type: NotificationTypes.ReactionCreated,
      targetType: 'artwork',
      targetId: 'a-1',
      title: 'Lan đã thích tác phẩm của bạn',
      body: 'Phố cổ mùa thu',
      data: { artworkId: 'a-1' },
    });

    expect(created).toBe(true);
    const sql = (query.mock.calls[0] as [string])[0];
    expect(sql).toContain(
      'ON CONFLICT (user_id, type, actor_id, target_type, target_id)',
    );
    expect(sql).toContain('DO NOTHING');
  });

  it('không thêm ON CONFLICT cho bình luận / đơn hàng', async () => {
    const svc = new NotificationsService({} as DataSource);
    const query = jest.fn().mockResolvedValue([{ id: 'n-2' }]);
    const m = { query } as unknown as EntityManager;

    await svc.create(m, {
      userId: 'u-1',
      actorId: 'u-2',
      type: NotificationTypes.CommentCreated,
      targetType: 'artwork',
      targetId: 'a-1',
      title: 'Bình luận mới',
    });

    const sql = (query.mock.calls[0] as [string])[0];
    expect(sql).not.toContain('ON CONFLICT');
  });

  it('markRead ném 404 khi không tìm thấy thông báo thuộc user', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const findOne = jest.fn().mockResolvedValue(null);
    const ds = {
      query,
      getRepository: jest.fn().mockReturnValue({ findOne }),
    } as unknown as DataSource;
    const svc = new NotificationsService(ds);

    await expect(svc.markRead(user, 'n-missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(findOne).toHaveBeenCalledWith({
      where: { id: 'n-missing', userId: user.id },
      select: { id: true, readAt: true },
    });
  });

  it('markRead trả thông báo đã đọc và unreadCount mới', async () => {
    const readAt = new Date('2026-12-08T00:00:00.000Z');
    const query = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ count: 0 }]);
    const findOne = jest.fn().mockResolvedValue({ id: 'n-1', readAt });
    const svc = new NotificationsService({
      query,
      getRepository: jest.fn().mockReturnValue({ findOne }),
    } as unknown as DataSource);

    await expect(svc.markRead(user, 'n-1')).resolves.toEqual({
      id: 'n-1',
      readAt: readAt.toISOString(),
      unreadCount: 0,
    });
  });

  it('markAllRead trả updatedCount và unreadCount = 0', async () => {
    const query = jest.fn().mockResolvedValue([{ id: 'n-1' }, { id: 'n-2' }]);
    const svc = new NotificationsService({ query } as unknown as DataSource);

    await expect(svc.markAllRead(user)).resolves.toEqual({
      updatedCount: 2,
      unreadCount: 0,
    });
  });
});
