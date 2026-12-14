/**
 * Sinh thêm dữ liệu mẫu số lượng lớn cho seed.ts: nghệ sĩ / gallery, nhà sưu tầm, tác phẩm, moment, sự kiện.
 * Dùng bộ sinh số ngẫu nhiên có hạt cố định => chạy lại seed luôn ra đúng cùng một bộ dữ liệu (id cố định,
 * không sinh bản trùng). Đặt SEED_BULK=0 trong môi trường để chỉ seed bộ nhỏ ban đầu.
 */

/** Bộ sinh số giả ngẫu nhiên mulberry32 (hạt cố định => kết quả lặp lại được). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261214);
const int = (min: number, max: number) =>
  min + Math.floor(rand() * (max - min + 1));
const pick = <T>(list: readonly T[]): T =>
  list[Math.floor(rand() * list.length)];
const pickSome = <T>(list: readonly T[], n: number): T[] => {
  const copy = [...list];
  const out: T[] = [];
  while (out.length < n && copy.length)
    out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  return out;
};

/** Bỏ dấu tiếng Việt để làm slug / email. */
export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const pad = (n: number) => String(n).padStart(12, '0');
/** Người dùng sinh thêm: 00000000-0000-4000-a000-0000000001xx (không đụng id bộ nhỏ). */
const userId = (n: number) => `00000000-0000-4000-a000-${pad(100 + n)}`;
const profileId = (n: number) => `00000000-0000-4000-b000-${pad(100 + n)}`;

export interface BulkUser {
  id: string;
  email: string;
  fullName: string;
  role: 'collector' | 'seller';
  city: string;
  interests: string[];
  onboarded: boolean;
}
export interface BulkSeller {
  userId: string;
  profileId: string;
  slug: string;
  displayName: string;
  type: 'individual' | 'gallery';
  bio: string;
  location: string;
  verified: boolean;
  featured: boolean;
  website?: string;
}
export interface BulkArtwork {
  seller: string;
  title: string;
  description: string;
  year: number;
  medium: string;
  w: number;
  h: number;
  d?: number;
  framed?: boolean;
  listing: 'for_sale' | 'inquire' | 'display_only';
  price?: number;
  qty?: number;
  sold?: number;
  offers?: boolean;
  status: 'draft' | 'published' | 'sold_out' | 'archived';
  tags: string[];
  images: number;
}
export interface BulkEvent {
  organizer: string;
  title: string;
  type: 'exhibition' | 'opening' | 'workshop' | 'talk' | 'online';
  description: string;
  /** Số ngày tính từ hôm chạy seed (âm = đã diễn ra) và giờ bắt đầu / thời lượng. */
  day: number;
  hour: number;
  hours: number;
  location: {
    mode: 'offline' | 'online';
    venue?: string;
    address?: string;
    url?: string;
  };
  capacity: number | null;
}

const CITIES = [
  'Hà Nội',
  'TP. Hồ Chí Minh',
  'Đà Nẵng',
  'Huế',
  'Hải Phòng',
  'Cần Thơ',
  'Đà Lạt',
  'Hội An',
  'Nha Trang',
  'Quy Nhơn',
] as const;
const LAST = [
  'Nguyễn',
  'Trần',
  'Lê',
  'Phạm',
  'Hoàng',
  'Vũ',
  'Đặng',
  'Bùi',
  'Đỗ',
  'Ngô',
  'Phan',
  'Đinh',
];
const MIDDLE = [
  'Thị',
  'Văn',
  'Minh',
  'Thu',
  'Quốc',
  'Ngọc',
  'Hải',
  'Thanh',
  'Gia',
  'Bảo',
];
const FIRST = [
  'An',
  'Bình',
  'Chi',
  'Dũng',
  'Giang',
  'Hà',
  'Hạnh',
  'Hiếu',
  'Huyền',
  'Khoa',
  'Linh',
  'Mai',
  'Nam',
  'Ngân',
  'Phong',
  'Quân',
  'Sơn',
  'Tâm',
  'Thảo',
  'Trang',
  'Tú',
  'Vy',
  'Yến',
  'Khánh',
];
const GALLERIES = [
  {
    name: 'Saigon Contemporary',
    city: 'TP. Hồ Chí Minh',
    area: 'Quận 3, TP. Hồ Chí Minh',
  },
  { name: 'Hội An Lantern Gallery', city: 'Hội An', area: 'Phố cổ Hội An' },
  { name: 'Đà Lạt Art House', city: 'Đà Lạt', area: 'Phường 1, Đà Lạt' },
  { name: 'Huế Heritage Studio', city: 'Huế', area: 'Thành phố Huế' },
] as const;

/** Chất liệu => tag hệ thống (phải có trong catalog). */
const MEDIUMS = [
  { label: 'Sơn dầu trên toan', tag: 'son-dau' },
  { label: 'Acrylic trên toan', tag: 'acrylic' },
  { label: 'Sơn mài trên vóc', tag: 'son-mai' },
  { label: 'Màu nước trên giấy', tag: 'mau-nuoc' },
  { label: 'Lụa', tag: 'lua' },
  { label: 'Giấy dó', tag: 'giay-do' },
  { label: 'Gốm men', tag: 'gom' },
  { label: 'Ảnh in fine-art', tag: 'nhiep-anh' },
  { label: 'Tranh số in giclée', tag: 'tranh-so' },
  { label: 'Chì than', tag: 'chi-than' },
  { label: 'Chất liệu hỗn hợp', tag: 'chat-lieu-hon-hop' },
  { label: 'Tranh in khắc gỗ', tag: 'tranh-in' },
] as const;
const STYLES = [
  'truu-tuong',
  'an-tuong',
  'bieu-hien',
  'dan-gian',
  'duong-dai',
  'hien-thuc',
  'toi-gian',
  'sieu-thuc',
];
const SUBJECTS = [
  {
    tag: 'phong-canh',
    words: [
      'Đồi chè',
      'Ruộng bậc thang',
      'Sông Hương',
      'Núi Bà Đen',
      'Đồng lúa',
    ],
  },
  {
    tag: 'do-thi',
    words: ['Phố đêm', 'Ngõ nhỏ', 'Chợ sớm', 'Ban công', 'Hẻm Sài Gòn'],
  },
  {
    tag: 'bien',
    words: ['Biển Quy Nhơn', 'Thuyền thúng', 'Sóng bạc', 'Bãi đá', 'Hòn Chồng'],
  },
  {
    tag: 'hoa',
    words: ['Sen hồng', 'Hoa giấy', 'Mai vàng', 'Bằng lăng', 'Hoa sữa'],
  },
  {
    tag: 'chan-dung',
    words: ['Thiếu nữ', 'Bà cụ', 'Em bé', 'Người lái đò', 'Cô hàng hoa'],
  },
  {
    tag: 'thien-nhien',
    words: ['Rừng thông', 'Mưa rào', 'Sương sớm', 'Gió mùa', 'Thác Bản Giốc'],
  },
  {
    tag: 'tinh-vat',
    words: ['Bình gốm', 'Ấm trà', 'Giỏ cam', 'Đèn lồng', 'Bát hoa'],
  },
  {
    tag: 'dong-vat',
    words: ['Đàn cò', 'Mèo mướp', 'Trâu cày', 'Chim sẻ', 'Cá chép'],
  },
  {
    tag: 'con-nguoi',
    words: [
      'Mùa gặt',
      'Phiên chợ',
      'Gánh hàng rong',
      'Lễ hội',
      'Người thợ gốm',
    ],
  },
  {
    tag: 'tam-linh',
    words: ['Chùa cổ', 'Khói hương', 'Đêm rằm', 'Đình làng', 'Tháp Chăm'],
  },
] as const;
const SUFFIX = [
  '',
  ' #2',
  ' #3',
  ' buổi sớm',
  ' lúc hoàng hôn',
  ' mùa thu',
  ' trong mưa',
  ' — bản phác',
];
const BIO_OPENERS = [
  'Họa sĩ trẻ theo đuổi',
  'Nghệ sĩ tự do, sáng tác chủ yếu bằng',
  'Tốt nghiệp ĐH Mỹ thuật, chuyên',
  'Hơn mười năm gắn bó với',
  'Nhiếp ảnh gia và họa sĩ, yêu thích',
];
const CAPTIONS = [
  'Một ngày ở xưởng vẽ',
  'Đang hoàn thiện lớp màu cuối',
  'Phác thảo cho bộ tranh mới',
  'Chuẩn bị đóng gói gửi khách',
  'Ánh sáng chiều nay đẹp quá',
  'Thử nghiệm chất liệu mới',
  'Hậu trường buổi chụp tác phẩm',
  'Góc làm việc quen thuộc',
];
const EVENT_TITLES: Record<BulkEvent['type'], string[]> = {
  exhibition: [
    'Triển lãm cá nhân “{x}”',
    'Triển lãm nhóm “{x}”',
    'Trưng bày “{x}”',
  ],
  opening: ['Khai mạc “{x}”', 'Đêm khai mạc mùa {x}'],
  workshop: [
    'Workshop {x} cho người mới',
    'Lớp ký họa {x}',
    'Workshop {x} cuối tuần',
  ],
  talk: ['Talk: Hành trình {x}', 'Trò chuyện cùng nghệ sĩ về {x}'],
  online: ['Livestream: {x}', 'Online talk: {x}'],
};
const EVENT_TOPICS = [
  'Ký ức phố',
  'Mùa nước nổi',
  'Sắc màu miền Trung',
  'Đất và lửa',
  'Lụa và sen',
  'Ánh sáng',
  'Những con đường',
];

export interface BulkData {
  users: BulkUser[];
  sellers: BulkSeller[];
  artworks: BulkArtwork[];
  events: BulkEvent[];
  /** Cặp [người theo dõi, nghệ sĩ]. */
  follows: [string, string][];
  /** Caption moment cho từng nghệ sĩ sinh thêm (ảnh lấy từ tác phẩm của chính họ). */
  momentCaptions: Map<string, string[]>;
  collectors: string[];
  artists: string[];
}

/** Sinh dữ liệu (ARTISTS nghệ sĩ cá nhân + 4 gallery, COLLECTORS nhà sưu tầm). */
export function buildBulk(ARTISTS = 16, COLLECTORS = 12): BulkData {
  const users: BulkUser[] = [];
  const sellers: BulkSeller[] = [];
  const artworks: BulkArtwork[] = [];
  const usedNames = new Set<string>();
  const newName = () => {
    for (;;) {
      const name = `${pick(LAST)} ${pick(MIDDLE)} ${pick(FIRST)}`;
      if (!usedNames.has(name)) {
        usedNames.add(name);
        return name;
      }
    }
  };

  let n = 0;
  const artists: string[] = [];
  for (let i = 0; i < ARTISTS + GALLERIES.length; i++) {
    n++;
    const gallery = i >= ARTISTS ? GALLERIES[i - ARTISTS] : null;
    const name = gallery ? gallery.name : newName();
    const city = gallery ? gallery.city : pick(CITIES);
    const main = pickSome(MEDIUMS, 2);
    const slug = slugify(name);
    const id = userId(n);
    artists.push(id);
    users.push({
      id,
      email: `${gallery ? slug : `artist.${slug}`}@artium.vn`,
      fullName: name,
      role: 'seller',
      city,
      interests: main.map((m) => m.tag),
      onboarded: true,
    });
    sellers.push({
      userId: id,
      profileId: profileId(n),
      slug,
      displayName: name,
      type: gallery ? 'gallery' : 'individual',
      bio: gallery
        ? `Không gian trưng bày nghệ thuật tại ${gallery.area}, giới thiệu nghệ sĩ trẻ Việt Nam.`
        : `${pick(BIO_OPENERS)} ${main[0].label.toLowerCase()} và ${main[1].label.toLowerCase()}. Sống và làm việc tại ${city}.`,
      location: gallery ? gallery.area : city,
      verified: rand() < 0.6,
      featured: rand() < 0.25,
      website: rand() < 0.4 ? `https://example.com/${slug}` : undefined,
    });

    // 4–7 tác phẩm mỗi người, đa số đã đăng; vài bản đã bán / hỏi giá / chỉ trưng bày / nháp
    const count = int(4, 7);
    for (let k = 0; k < count; k++) {
      const medium = rand() < 0.7 ? pick(main) : pick(MEDIUMS);
      const subject = pick(SUBJECTS);
      const roll = rand();
      const listing: BulkArtwork['listing'] =
        roll < 0.7 ? 'for_sale' : roll < 0.85 ? 'inquire' : 'display_only';
      const qty =
        medium.tag === 'tranh-in' || medium.tag === 'nhiep-anh'
          ? int(5, 20)
          : 1;
      const soldOut = listing === 'for_sale' && qty === 1 && rand() < 0.15;
      const draft = !soldOut && rand() < 0.08;
      const w = int(3, 12) * 10;
      const h = int(3, 12) * 10;
      artworks.push({
        seller: id,
        title: `${pick(subject.words)}${pick(SUFFIX)}`,
        description: `${medium.label} về chủ đề ${subject.words[0].toLowerCase()}. Tác phẩm ${
          rand() < 0.5
            ? 'nằm trong bộ sưu tập mới nhất'
            : 'được hoàn thành sau nhiều tháng thử nghiệm'
        } của ${name}.`,
        year: int(2016, 2026),
        medium: medium.label,
        w,
        h,
        d: medium.tag === 'gom' ? int(10, 40) : undefined,
        framed: rand() < 0.4,
        listing,
        price: listing === 'for_sale' ? int(3, 120) * 500_000 : undefined,
        qty,
        sold: soldOut ? 1 : qty > 1 ? int(0, Math.floor(qty / 2)) : 0,
        offers: listing === 'for_sale' && rand() < 0.3,
        status: soldOut ? 'sold_out' : draft ? 'draft' : 'published',
        tags: [...new Set([medium.tag, subject.tag, pick(STYLES)])],
        images: int(1, 3),
      });
    }
  }

  const collectors: string[] = [];
  for (let i = 0; i < COLLECTORS; i++) {
    n++;
    const name = newName();
    const id = userId(n);
    collectors.push(id);
    users.push({
      id,
      email: `collector.${slugify(name)}@artium.vn`,
      fullName: name,
      role: 'collector',
      city: pick(CITIES),
      interests: pickSome(
        MEDIUMS.map((m) => m.tag),
        int(1, 4),
      ),
      onboarded: true,
    });
  }

  // Theo dõi: mỗi nhà sưu tầm theo dõi 3–8 nghệ sĩ, nghệ sĩ theo dõi lẫn nhau vài người
  const follows: [string, string][] = [];
  for (const c of collectors)
    for (const a of pickSome(artists, int(3, 8))) follows.push([c, a]);
  for (const a of artists)
    for (const b of pickSome(
      artists.filter((x) => x !== a),
      int(1, 4),
    ))
      follows.push([a, b]);

  const momentCaptions = new Map<string, string[]>();
  for (const a of artists) momentCaptions.set(a, pickSome(CAPTIONS, int(1, 3)));

  // Sự kiện: 1–2 mỗi nghệ sĩ, trải từ 3 tuần trước đến 6 tuần tới
  const events: BulkEvent[] = [];
  for (const [i, s] of sellers.entries()) {
    const howMany = s.type === 'gallery' ? 3 : rand() < 0.6 ? 1 : 2;
    for (let k = 0; k < howMany; k++) {
      const type: BulkEvent['type'] =
        s.type === 'gallery'
          ? pick(['exhibition', 'opening', 'talk'] as const)
          : pick(['exhibition', 'workshop', 'talk', 'online'] as const);
      const title = pick(EVENT_TITLES[type]).replace(
        '{x}',
        pick(EVENT_TOPICS).toLowerCase(),
      );
      const exhibition = type === 'exhibition';
      events.push({
        organizer: s.userId,
        title: title.charAt(0).toUpperCase() + title.slice(1),
        type,
        description: `${s.displayName} mời bạn tham gia. ${
          exhibition
            ? 'Vào cửa tự do, nghệ sĩ có mặt các buổi chiều cuối tuần.'
            : 'Số chỗ có hạn, đăng ký sớm để giữ chỗ.'
        }`,
        day: int(-21, 42) + (i % 3),
        hour: pick([9, 10, 14, 15, 18, 19]),
        hours: exhibition ? 24 * int(3, 10) : int(2, 3),
        location:
          type === 'online'
            ? {
                mode: 'online',
                url: `https://meet.google.com/artium-${slugify(s.slug).slice(0, 12)}`,
              }
            : {
                mode: 'offline',
                venue:
                  s.type === 'gallery'
                    ? s.displayName
                    : `Xưởng ${s.displayName}`,
                address: s.location,
              },
        capacity: exhibition ? null : pick([10, 15, 20, 30, 50]),
      });
    }
  }

  return {
    users,
    sellers,
    artworks,
    events,
    follows,
    momentCaptions,
    collectors,
    artists,
  };
}

/** Số lượt tym cho tác phẩm thứ i (có cả tác phẩm trên ngưỡng "Nổi bật"). */
export function likeCount(i: number, max: number): number {
  const r = rng(1000 + i)();
  return Math.min(max, Math.floor(r * r * 14));
}
