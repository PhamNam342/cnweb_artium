import type { PublicQuery } from '../artworks/artworks-api';
import type { Tag, TagCategory } from '../artworks/types';

/** Tab của trang Khám phá (Figma "Discover page"), lưu trên URL: /home?tab=artworks */
export type DiscoverTab =
  'top' | 'nearby' | 'artworks' | 'profiles' | 'moments' | 'events' | 'inspired';

export interface TabDef {
  id: DiscoverTab;
  label: string;
  /** Placeholder ô tìm kiếm riêng từng tab; null = ẩn ô tìm kiếm. */
  search: string | null;
  /** Có nút Bộ lọc không. */
  filters: 'artworks' | 'profiles' | null;
}

export const TABS: TabDef[] = [
  { id: 'top', label: 'Nổi bật', search: 'Thử “sơn mài phố cổ”', filters: 'artworks' },
  { id: 'nearby', label: 'Gần bạn', search: 'Tìm nghệ sĩ gần bạn', filters: null },
  { id: 'artworks', label: 'Tác phẩm', search: 'Thử “tranh sơn dầu biển”', filters: 'artworks' },
  { id: 'profiles', label: 'Nghệ sĩ', search: 'Tìm nghệ sĩ, gallery', filters: 'profiles' },
  { id: 'moments', label: 'Moments', search: null, filters: null },
  { id: 'events', label: 'Sự kiện', search: null, filters: null },
  { id: 'inspired', label: 'Cảm hứng', search: null, filters: null },
];

export function tabOf(v: string | null): TabDef {
  return TABS.find((t) => t.id === v) ?? TABS[0];
}

/** Một lựa chọn trong nhóm lọc (chip). */
export interface FilterOption {
  value: string;
  label: string;
}

/** Nhóm lọc trong popover. `multi`: chọn nhiều (giá trị nối bằng dấu phẩy trên URL). */
export interface FilterGroup {
  key: string;
  label: string;
  hint?: string;
  multi: boolean;
  options: FilterOption[];
}

export const PRICE_RANGES: (FilterOption & { min?: number; max?: number })[] = [
  { value: 'u5', label: 'Dưới 5 triệu', max: 5_000_000 },
  { value: '5-20', label: '5 – 20 triệu', min: 5_000_000, max: 20_000_000 },
  { value: '20-50', label: '20 – 50 triệu', min: 20_000_000, max: 50_000_000 },
  { value: '50-100', label: '50 – 100 triệu', min: 50_000_000, max: 100_000_000 },
  { value: 'o100', label: 'Trên 100 triệu', min: 100_000_000 },
];

const SIZES: FilterOption[] = [
  { value: 'small', label: 'Nhỏ (< 46 cm)' },
  { value: 'medium', label: 'Vừa (46 – 91 cm)' },
  { value: 'large', label: 'Lớn (91 – 152 cm)' },
  { value: 'xlarge', label: 'Rất lớn (152 – 213 cm)' },
  { value: 'oversized', label: 'Quá khổ (> 213 cm)' },
];

const TAG_GROUPS: { category: TagCategory; key: string; label: string }[] = [
  { category: 'medium', key: 'medium', label: 'Chất liệu' },
  { category: 'style', key: 'style', label: 'Phong cách' },
  { category: 'subject', key: 'subject', label: 'Chủ đề' },
];

/** Các nhóm lọc tác phẩm (tab Nổi bật, Tác phẩm). Tag hệ thống chia theo chất liệu / phong cách / chủ đề. */
export function artworkGroups(tags: Tag[]): FilterGroup[] {
  return [
    {
      key: 'sort',
      label: 'Sắp xếp',
      multi: false,
      options: [
        { value: 'newest', label: 'Mới đăng' },
        { value: 'popular', label: 'Được yêu thích' },
        { value: 'price_asc', label: 'Giá tăng dần' },
        { value: 'price_desc', label: 'Giá giảm dần' },
      ],
    },
    { key: 'price', label: 'Giá', hint: 'VND', multi: false, options: PRICE_RANGES },
    { key: 'size', label: 'Kích thước', hint: 'cạnh dài nhất', multi: false, options: SIZES },
    {
      key: 'orientation',
      label: 'Hướng tranh',
      multi: false,
      options: [
        { value: 'portrait', label: 'Dọc' },
        { value: 'square', label: 'Vuông' },
        { value: 'landscape', label: 'Ngang' },
      ],
    },
    {
      key: 'type',
      label: 'Hình thức',
      multi: false,
      options: [
        { value: 'for_sale', label: 'Đang bán' },
        { value: 'inquire', label: 'Hỏi giá' },
        { value: 'display_only', label: 'Trưng bày' },
      ],
    },
    ...TAG_GROUPS.map((g) => ({
      key: g.key,
      label: g.label,
      multi: true,
      options: tags
        .filter((t) => t.category === g.category)
        .map((t) => ({ value: t.slug, label: t.name })),
    })).filter((g) => g.options.length > 0),
  ];
}

/** Thành phố gợi ý cho tab Gần bạn và bộ lọc địa điểm nghệ sĩ. */
export const CITIES = ['Hà Nội', 'TP. Hồ Chí Minh', 'Đà Nẵng', 'Huế', 'Hội An', 'Đà Lạt'];

export const PROFILE_GROUPS: FilterGroup[] = [
  {
    key: 'ptype',
    label: 'Loại hồ sơ',
    multi: false,
    options: [
      { value: 'individual', label: 'Nghệ sĩ' },
      { value: 'gallery', label: 'Gallery' },
      { value: 'institution', label: 'Tổ chức' },
    ],
  },
  {
    key: 'location',
    label: 'Địa điểm',
    multi: false,
    options: CITIES.map((c) => ({
      value: c,
      label: c,
    })),
  },
];

/** Giá trị đang chọn của một nhóm (multi: mảng các giá trị). */
export function selected(params: URLSearchParams, g: FilterGroup): string[] {
  const v = params.get(g.key);
  if (!v) return [];
  return g.multi ? v.split(',').filter(Boolean) : [v];
}

/** Số lựa chọn đang áp dụng (không tính sắp xếp). */
export function countApplied(params: URLSearchParams, groups: FilterGroup[]): number {
  return groups.filter((g) => g.key !== 'sort').reduce((n, g) => n + selected(params, g).length, 0);
}

/** Đọc URL → tham số GET /api/artworks. */
export function artworkQuery(params: URLSearchParams, tab: DiscoverTab): PublicQuery {
  const price = PRICE_RANGES.find((p) => p.value === params.get('price'));
  const tags = ['medium', 'style', 'subject'].flatMap((k) =>
    (params.get(k) ?? '').split(',').filter(Boolean),
  );
  return {
    q: params.get('q') || undefined,
    sort: params.get('sort') || (tab === 'top' ? 'popular' : 'newest'),
    listingType: params.get('type') || undefined,
    tags: tags.length ? tags : undefined,
    minPrice: price?.min,
    maxPrice: price?.max,
    size: params.get('size') || undefined,
    orientation: params.get('orientation') || undefined,
    sellerSlug: params.get('seller') || undefined,
  };
}
