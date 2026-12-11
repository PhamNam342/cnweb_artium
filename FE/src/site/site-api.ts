import { api } from '../lib/api';

export type SiteTemplate = 'classic' | 'gallery' | 'dark';

export interface SiteSettings {
  isPublished: boolean;
  template: SiteTemplate;
  accentColor: string;
  headline: string | null;
  about: string | null;
  heroArtworkId: string | null;
  featuredArtworkIds: string[];
  showPrices: boolean;
  newsletterEnabled: boolean;
  newsletterTitle: string | null;
  contactEmail: string | null;
}

export interface MySite extends SiteSettings {
  slug: string | null;
  subscribers: number;
  publishedAt: string | null;
  updatedAt: string | null;
}

export interface SiteArtwork {
  id: string;
  title: string;
  coverImageUrl: string | null;
  price: number | null;
  status: string;
}

export interface PublicSite {
  slug: string;
  sellerId: string;
  name: string;
  template: SiteTemplate;
  accentColor: string;
  headline: string | null;
  about: string | null;
  hero: SiteArtwork | null;
  featured: SiteArtwork[];
  showPrices: boolean;
  newsletter: { enabled: boolean; title: string | null };
  contactEmail: string | null;
}

/** Trang portfolio riêng của nghệ sĩ (crm service). */
export const siteApi = {
  mine: (signal?: AbortSignal) => api<MySite>('/crm/site', { signal }),
  save: (body: SiteSettings) => api<MySite>('/crm/site', { method: 'PUT', body }),
  get: (slug: string, signal?: AbortSignal) =>
    api<PublicSite>(`/crm/sites/${encodeURIComponent(slug)}`, { signal }),
  subscribe: (slug: string, body: { email: string; fullName?: string; website?: string }) =>
    api<{ ok: true }>(`/crm/sites/${encodeURIComponent(slug)}/subscribe`, { body }),
};

/** Đường dẫn công khai của trang portfolio. */
export const siteUrl = (slug: string) => `${window.location.origin}/site/${slug}`;
