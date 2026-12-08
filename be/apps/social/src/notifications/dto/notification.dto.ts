import { NotificationType } from '../notification.entity';

export interface NotificationActor {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  sellerSlug: string | null;
}

export interface NotificationView {
  id: string;
  type: string;
  targetType: string | null;
  targetId: string | null;
  title: string;
  body: string | null;
  data: Record<string, unknown>;
  actor: NotificationActor | null;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadCountView {
  count: number;
}

export interface MarkReadView {
  id: string;
  readAt: string;
  unreadCount: number;
}

export interface MarkAllReadView {
  updatedCount: number;
  unreadCount: number;
}

export interface CreateNotificationInput {
  userId: string;
  actorId?: string | null;
  type: NotificationType;
  targetType?: string | null;
  targetId?: string | null;
  title: string;
  body?: string | null;
  data?: Record<string, unknown>;
}
