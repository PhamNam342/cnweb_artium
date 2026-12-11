export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type ContactSource = 'manual' | 'purchase' | 'event' | 'inquiry' | 'import' | 'website';
export type ContactStatus = 'active' | 'unsubscribed' | 'bounced';

export interface Contact {
  id: string;
  userId: string | null;
  email: string;
  fullName: string | null;
  phone: string | null;
  source: ContactSource;
  status: ContactStatus;
  tags: string[];
  notes: string | null;
  totalOrders: number;
  totalSpent: number;
  lastOrderAt: string | null;
  createdAt: string;
  segments?: { id: string; name: string }[];
}

export interface ContactStats {
  total: number;
  active: number;
  customers: number;
  revenue: number;
}

export type ContactSort = 'recent' | 'spent' | 'last_order' | 'name';

export interface ContactQuery {
  q?: string;
  status?: ContactStatus;
  source?: ContactSource;
  tag?: string;
  segmentId?: string;
  sort?: ContactSort;
  page?: number;
  pageSize?: number;
}

export interface ContactInput {
  email?: string;
  fullName?: string | null;
  phone?: string | null;
  tags?: string[];
  notes?: string | null;
  status?: 'active' | 'unsubscribed';
}

export type SegmentType = 'static' | 'dynamic';
export type SegmentField =
  'total_spent' | 'total_orders' | 'last_order_days' | 'created_days' | 'source' | 'tag';
export type SegmentOp = 'gte' | 'lte' | 'eq' | 'neq';
export interface SegmentRule {
  field: SegmentField;
  op: SegmentOp;
  value: string | number;
}

export interface Segment {
  id: string;
  name: string;
  type: SegmentType;
  rules: SegmentRule[] | null;
  memberCount: number;
  lastComputedAt: string | null;
  createdAt: string;
}

export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'cancelled';
export type RecipientStatus = 'pending' | 'sent' | 'failed' | 'bounced';

export interface Campaign {
  id: string;
  name: string;
  subject: string;
  body: string;
  bodyHtml: string;
  status: CampaignStatus;
  scheduledAt: string | null;
  sentAt: string | null;
  segments: { id: string; name: string; memberCount: number }[];
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  pendingCount: number;
  openedCount: number;
  clickedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignInput {
  name: string;
  subject: string;
  body: string;
  segmentIds: string[];
}

export interface Recipient {
  id: string;
  contactId: string;
  email: string;
  fullName: string | null;
  status: RecipientStatus;
  sentAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  error: string | null;
}

export type PrivateViewStatus = 'active' | 'expired' | 'revoked';

export interface PrivateViewArtwork {
  artworkId: string;
  title: string;
  coverImageUrl: string | null;
  price: number | null;
  status: string;
  note: string | null;
  purchasable: boolean;
}

export interface PrivateView {
  id: string;
  title: string;
  description: string | null;
  url: string;
  status: PrivateViewStatus;
  expiresAt: string | null;
  maxViews: number | null;
  viewCount: number;
  showPrices: boolean;
  allowPurchase: boolean;
  hasPassword: boolean;
  artworks: PrivateViewArtwork[];
  inviteeCount: number;
  viewedInviteeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PrivateViewInput {
  title: string;
  description?: string | null;
  artworks: { artworkId: string; note?: string | null }[];
  expiresAt?: string | null;
  maxViews?: number | null;
  showPrices?: boolean;
  allowPurchase?: boolean;
  /** Bỏ qua = giữ nguyên, null = bỏ mật khẩu. */
  password?: string | null;
}

export interface Invitee {
  id: string;
  contactId: string | null;
  email: string;
  fullName: string | null;
  invitedAt: string;
  viewedAt: string | null;
}

export type PublicPrivateView =
  | { locked: true; title: string; sellerName: string }
  | {
      locked: false;
      title: string;
      description: string | null;
      sellerName: string;
      sellerSlug: string | null;
      expiresAt: string | null;
      showPrices: boolean;
      artworks: PrivateViewArtwork[];
    };
