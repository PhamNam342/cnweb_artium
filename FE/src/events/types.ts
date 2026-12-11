export type EventType = 'exhibition' | 'opening' | 'workshop' | 'talk' | 'online';
export type EventStatus = 'draft' | 'published' | 'cancelled' | 'completed';
export type EventVisibility = 'public' | 'invite_only';
export type EventPhase = 'upcoming' | 'ongoing' | 'ended';
export type RegistrationStatus = 'registered' | 'waitlisted' | 'cancelled';

export interface EventLocation {
  mode: 'offline' | 'online';
  venue?: string | null;
  address?: string | null;
  url?: string | null;
}

export interface EventPerson {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  sellerSlug: string | null;
}

export interface EventSummary {
  id: string;
  title: string;
  type: EventType;
  status: EventStatus;
  visibility: EventVisibility;
  phase: EventPhase;
  startsAt: string;
  endsAt: string;
  timezone: string;
  location: EventLocation;
  coverImageUrl: string | null;
  capacity: number | null;
  registeredCount: number;
  /** null = không giới hạn. */
  seatsLeft: number | null;
  waitlistCount: number;
  registrationOpen: boolean;
  registrationDeadline: string | null;
  organizer: EventPerson;
}

export interface EventArtwork {
  id: string;
  title: string;
  coverImageUrl: string | null;
  isFeatured: boolean;
}

export interface MyRegistration {
  id: string;
  status: RegistrationStatus;
  guestCount: number;
  waitlistPosition: number | null;
  checkedInAt: string | null;
  createdAt: string;
}

export interface EventDetail extends EventSummary {
  description: string | null;
  publishedAt: string | null;
  cancelledAt: string | null;
  artworks: EventArtwork[];
  myRegistration: MyRegistration | null;
  isOrganizer: boolean;
  /** Figma "Guests": Going / Maybe / Invited. */
  guestStats: { going: number; maybe: number; invited: number };
  /** Chỉ người tổ chức thấy: sự kiện đang bị quản trị viên ẩn. */
  moderation?: { hiddenAt: string; reason: string | null } | null;
}

export type InviteRsvp = 'pending' | 'going' | 'maybe' | 'not_going';
export type InviteDelivery = 'pending' | 'sent' | 'failed';

/** Một người đã mời (Figma "Guest list / invited"). */
export interface EventInvite {
  id: string;
  email: string;
  name: string | null;
  /** Tài khoản Artium cùng email ("Trên Artium?"). */
  user: EventPerson | null;
  rsvp: InviteRsvp;
  delivery: InviteDelivery;
  deliveryError: string | null;
  invitedAt: string;
  lastSentAt: string | null;
  respondedAt: string | null;
}

export interface InviteStats {
  invited: number;
  pending: number;
  going: number;
  maybe: number;
  notGoing: number;
  failed: number;
}

export interface InviteRecipient {
  email: string;
  name?: string | null;
}

/** Trang phản hồi lời mời (mở từ link email, không cần đăng nhập). */
export interface Invitation {
  event: EventDetail;
  invite: {
    email: string;
    name: string | null;
    rsvp: InviteRsvp;
    respondedAt: string | null;
    onArtium: boolean;
  };
  registration: MyRegistration | null;
}

export interface Registration {
  id: string;
  user: EventPerson | null;
  guestName: string | null;
  guestEmail: string | null;
  guestCount: number;
  status: RegistrationStatus;
  source: 'online' | 'invite' | 'walk_in';
  waitlistPosition: number | null;
  checkedInAt: string | null;
  createdAt: string;
}

export interface RegistrationStats {
  seats: number;
  registered: number;
  waitlisted: number;
  cancelled: number;
}

export interface EventCover {
  publicId: string;
  version: number;
  signature: string;
}

/** Form tạo / sửa. cover: bỏ trống = giữ ảnh cũ, null = gỡ ảnh. */
export interface EventInput {
  title: string;
  description: string | null;
  type: EventType;
  visibility: EventVisibility;
  startsAt: string;
  endsAt: string;
  location: EventLocation;
  capacity: number | null;
  registrationDeadline: string | null;
  cover?: EventCover | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
