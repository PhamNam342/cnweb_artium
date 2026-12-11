import type { UploadTicket } from '../artworks/types';
import { api } from '../lib/api';
import type {
  EventDetail,
  EventInput,
  EventStatus,
  EventSummary,
  EventInvite,
  EventType,
  Invitation,
  InviteRecipient,
  InviteRsvp,
  InviteStats,
  MyRegistration,
  Page,
  Registration,
  RegistrationStats,
  RegistrationStatus,
} from './types';

export interface EventListQuery {
  when?: 'upcoming' | 'past';
  type?: EventType;
  organizerId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

const str = (n?: number) => (n ? String(n) : undefined);

/** Client API sự kiện (gateway /api/events → social service). */
export const eventsApi = {
  list: (q: EventListQuery, signal?: AbortSignal) =>
    api<Page<EventSummary>>('/events', {
      signal,
      query: {
        when: q.when,
        type: q.type,
        organizerId: q.organizerId,
        q: q.q || undefined,
        page: str(q.page),
        pageSize: str(q.pageSize),
      },
    }),
  get: (id: string, signal?: AbortSignal) => api<EventDetail>(`/events/${id}`, { signal }),
  register: (id: string, guestCount: number) =>
    api<EventDetail>(`/events/${id}/register`, { body: { guestCount } }),
  unregister: (id: string) => api<EventDetail>(`/events/${id}/register`, { method: 'DELETE' }),
  myRegistrations: (when: 'upcoming' | 'past', page = 1, signal?: AbortSignal) =>
    api<Page<{ registration: MyRegistration; event: EventSummary }>>('/events/registrations/me', {
      signal,
      query: { when, page: String(page), pageSize: '12' },
    }),

  /* Người tổ chức */
  mine: (status: EventStatus | undefined, page = 1, signal?: AbortSignal) =>
    api<Page<EventSummary> & { counts: Record<EventStatus, number> }>('/events/mine', {
      signal,
      query: { status, page: String(page), pageSize: '20' },
    }),
  create: (body: EventInput) => api<EventDetail>('/events', { body }),
  update: (id: string, body: EventInput) =>
    api<EventDetail>(`/events/${id}`, { method: 'PUT', body }),
  publish: (id: string) => api<EventDetail>(`/events/${id}/publish`, { method: 'POST' }),
  cancel: (id: string) => api<EventDetail>(`/events/${id}/cancel`, { method: 'POST' }),
  remove: (id: string) => api<void>(`/events/${id}`, { method: 'DELETE' }),
  setArtworks: (id: string, items: { artworkId: string; isFeatured: boolean }[]) =>
    api<EventDetail>(`/events/${id}/artworks`, { method: 'PUT', body: { items } }),
  registrations: (
    id: string,
    status: RegistrationStatus | undefined,
    page = 1,
    signal?: AbortSignal,
  ) =>
    api<Page<Registration> & { stats: RegistrationStats }>(`/events/${id}/registrations`, {
      signal,
      query: { status, page: String(page), pageSize: '50' },
    }),
  /** Gửi lời mời (server bỏ qua người đã mời; ≤ 500 / lần). */
  sendInvites: (id: string, recipients: InviteRecipient[], message?: string | null) =>
    api<{ invited: number; skipped: number; failed: number }>(`/events/${id}/invites`, {
      body: { recipients, ...(message ? { message } : {}) },
    }),
  invites: (
    id: string,
    q: { rsvp?: InviteRsvp; q?: string; page?: number },
    signal?: AbortSignal,
  ) =>
    api<Page<EventInvite> & { stats: InviteStats }>(`/events/${id}/invites`, {
      signal,
      query: { rsvp: q.rsvp, q: q.q || undefined, page: String(q.page ?? 1), pageSize: '50' },
    }),
  invitePreview: (id: string, signal?: AbortSignal) =>
    api<{ subject: string; html: string }>(`/events/${id}/invite-preview`, { signal }),
  resendInvite: (id: string, inviteId: string) =>
    api<EventInvite>(`/events/${id}/invites/${inviteId}/resend`, { method: 'POST' }),
  revokeInvite: (id: string, inviteId: string) =>
    api<void>(`/events/${id}/invites/${inviteId}`, { method: 'DELETE' }),

  /* Người được mời (link trong email) */
  invitation: (token: string, signal?: AbortSignal) =>
    api<Invitation>(`/events/invites/${encodeURIComponent(token)}`, { signal }),
  rsvp: (token: string, response: Exclude<InviteRsvp, 'pending'>, guestCount?: number) =>
    api<Invitation>(`/events/invites/${encodeURIComponent(token)}/rsvp`, {
      body: { response, ...(guestCount ? { guestCount } : {}) },
    }),

  /** Ticket không có maxBytes: FE tự giới hạn (COVER_MAX_BYTES). */
  uploadTicket: () =>
    api<Omit<UploadTicket, 'maxBytes'>>('/events/upload-ticket', { method: 'POST' }),
};
