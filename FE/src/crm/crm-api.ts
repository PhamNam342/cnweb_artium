import { api } from '../lib/api';
import type {
  Campaign,
  CampaignInput,
  CampaignStatus,
  Contact,
  ContactInput,
  ContactQuery,
  ContactStats,
  Invitee,
  Page,
  PrivateView,
  PrivateViewInput,
  PublicPrivateView,
  Recipient,
  RecipientStatus,
  Segment,
  SegmentRule,
  SegmentType,
} from './types';

const str = (n?: number) => (n ? String(n) : undefined);

/** Client API CRM (gateway /api/crm → crm service). */
export const crmApi = {
  /* Danh bạ */
  contacts: (q: ContactQuery, signal?: AbortSignal) =>
    api<Page<Contact> & { stats: ContactStats }>('/crm/contacts', {
      signal,
      query: {
        q: q.q || undefined,
        status: q.status,
        source: q.source,
        tag: q.tag,
        segmentId: q.segmentId,
        sort: q.sort,
        page: str(q.page),
        pageSize: str(q.pageSize),
      },
    }),
  contact: (id: string, signal?: AbortSignal) => api<Contact>(`/crm/contacts/${id}`, { signal }),
  tags: (signal?: AbortSignal) => api<string[]>('/crm/contacts/tags', { signal }),
  createContact: (body: ContactInput) => api<Contact>('/crm/contacts', { body }),
  updateContact: (id: string, body: ContactInput) =>
    api<Contact>(`/crm/contacts/${id}`, { method: 'PATCH', body }),
  removeContact: (id: string) => api<void>(`/crm/contacts/${id}`, { method: 'DELETE' }),
  importContacts: (rows: { email: string; fullName?: string; phone?: string; tags?: string[] }[]) =>
    api<{ created: number; updated: number }>('/crm/contacts/import', { body: { rows } }),
  bulk: (ids: string[], action: 'add_tag' | 'remove_tag' | 'delete', tag?: string) =>
    api<{ affected: number }>('/crm/contacts/bulk', { body: { ids, action, tag } }),

  /* Nhóm khách */
  segments: (signal?: AbortSignal) => api<Segment[]>('/crm/segments', { signal }),
  saveSegment: (
    id: string | null,
    body: { name: string; type: SegmentType; rules?: SegmentRule[]; contactIds?: string[] },
  ) =>
    id
      ? api<Segment>(`/crm/segments/${id}`, { method: 'PUT', body })
      : api<Segment>('/crm/segments', { body }),
  removeSegment: (id: string) => api<void>(`/crm/segments/${id}`, { method: 'DELETE' }),
  previewSegment: (rules: SegmentRule[]) =>
    api<{ count: number }>('/crm/segments/preview', { body: { rules } }),
  addMembers: (id: string, contactIds: string[]) =>
    api<Segment>(`/crm/segments/${id}/members`, { body: { contactIds } }),
  removeMember: (id: string, contactId: string) =>
    api<Segment>(`/crm/segments/${id}/members/${contactId}`, { method: 'DELETE' }),

  /* Email marketing */
  campaigns: (status: CampaignStatus | undefined, page = 1, signal?: AbortSignal) =>
    api<Page<Campaign> & { counts: Record<CampaignStatus, number> }>('/crm/campaigns', {
      signal,
      query: { status, page: String(page), pageSize: '20' },
    }),
  campaign: (id: string, signal?: AbortSignal) => api<Campaign>(`/crm/campaigns/${id}`, { signal }),
  audience: (segmentIds: string[], signal?: AbortSignal) =>
    api<{ count: number }>('/crm/campaigns/audience', {
      signal,
      query: { segmentIds: segmentIds.join(',') || undefined },
    }),
  saveCampaign: (id: string | null, body: CampaignInput) =>
    id
      ? api<Campaign>(`/crm/campaigns/${id}`, { method: 'PUT', body })
      : api<Campaign>('/crm/campaigns', { body }),
  removeCampaign: (id: string) => api<void>(`/crm/campaigns/${id}`, { method: 'DELETE' }),
  sendTest: (id: string) => api<{ to: string }>(`/crm/campaigns/${id}/send-test`, { body: {} }),
  schedule: (id: string, scheduledAt: string | null) =>
    api<Campaign>(`/crm/campaigns/${id}/schedule`, { body: { scheduledAt } }),
  unschedule: (id: string) => api<Campaign>(`/crm/campaigns/${id}/unschedule`, { body: {} }),
  cancelCampaign: (id: string) => api<Campaign>(`/crm/campaigns/${id}/cancel`, { body: {} }),
  duplicate: (id: string) => api<Campaign>(`/crm/campaigns/${id}/duplicate`, { body: {} }),
  recipients: (id: string, status: RecipientStatus | undefined, page = 1, signal?: AbortSignal) =>
    api<Page<Recipient>>(`/crm/campaigns/${id}/recipients`, {
      signal,
      query: { status, page: String(page), pageSize: '50' },
    }),

  /* Phòng xem riêng */
  privateViews: (signal?: AbortSignal) => api<PrivateView[]>('/crm/private-views', { signal }),
  privateView: (id: string, signal?: AbortSignal) =>
    api<PrivateView>(`/crm/private-views/${id}`, { signal }),
  savePrivateView: (id: string | null, body: PrivateViewInput) =>
    id
      ? api<PrivateView>(`/crm/private-views/${id}`, { method: 'PUT', body })
      : api<PrivateView>('/crm/private-views', { body }),
  removePrivateView: (id: string) => api<void>(`/crm/private-views/${id}`, { method: 'DELETE' }),
  revoke: (id: string) => api<PrivateView>(`/crm/private-views/${id}/revoke`, { body: {} }),
  rotateLink: (id: string) =>
    api<PrivateView>(`/crm/private-views/${id}/rotate-link`, { body: {} }),
  invitees: (id: string, signal?: AbortSignal) =>
    api<Invitee[]>(`/crm/private-views/${id}/invitees`, { signal }),
  invite: (
    id: string,
    body: {
      contactIds?: string[];
      segmentIds?: string[];
      emails?: string[];
      allContacts?: boolean;
      sendEmail?: boolean;
    },
  ) =>
    api<{ invited: number; emailed: number; invitees: Invitee[] }>(
      `/crm/private-views/${id}/invitees`,
      { body },
    ),
  invitePreview: (id: string, signal?: AbortSignal) =>
    api<{ subject: string; html: string }>(`/crm/private-views/${id}/invite-preview`, { signal }),
  /** Khách / nhóm / tất cả khách => danh sách email (để mời vào sự kiện). */
  resolveAudience: (body: {
    contactIds?: string[];
    segmentIds?: string[];
    allContacts?: boolean;
  }) =>
    api<{ recipients: { contactId: string; email: string; name: string | null }[]; total: number }>(
      '/crm/audience/resolve',
      { body },
    ),
  removeInvitee: (id: string, inviteeId: string) =>
    api<void>(`/crm/private-views/${id}/invitees/${inviteeId}`, { method: 'DELETE' }),

  /* Công khai */
  openView: (token: string, inviteeId: string | null, signal?: AbortSignal) =>
    api<PublicPrivateView>(`/crm/pv/${encodeURIComponent(token)}`, {
      signal,
      skipRefresh: true,
      query: { i: inviteeId ?? undefined },
    }),
  unlockView: (token: string, password: string, inviteeId: string | null) =>
    api<PublicPrivateView>(`/crm/pv/${encodeURIComponent(token)}/unlock`, {
      skipRefresh: true,
      body: { password },
      query: { i: inviteeId ?? undefined },
    }),
};
