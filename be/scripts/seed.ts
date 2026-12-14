/**
 * Đổ dữ liệu mẫu cho môi trường dev (identity_db + catalog_db), rồi đồng bộ projection sang social_db.
 *   npm run seed
 * Chạy lại bao nhiêu lần cũng được: dữ liệu mẫu cũ (theo email / id cố định) bị xóa rồi tạo lại.
 * Lưu ý: xóa TOÀN BỘ tác phẩm / thư mục / tag riêng của các tài khoản nghệ sĩ mẫu (kể cả thứ tạo tay khi
 * đăng nhập bằng các tài khoản đó). Tài khoản tự đăng ký không bị ảnh hưởng.
 * Ảnh tác phẩm: nếu be/.env có CLOUDINARY_*, ảnh mẫu được tải lên Cloudinary và tác phẩm được đăng;
 * nếu chưa có, tác phẩm chỉ ở dạng bản nháp (không ảnh).
 */
import { hash } from 'argon2';
import { v2 as cloudinary } from 'cloudinary';
import { config } from 'dotenv';
import { createHash, createHmac } from 'node:crypto';
import { join } from 'node:path';
import { DataSource, QueryRunner } from 'typeorm';
import { syncCommerceProjections } from './commerce-sync';
import { syncCrmProjections } from './crm-sync';
import { buildBulk, likeCount } from './seed-bulk';
import { syncSocialProjections } from './social-sync';

config({ path: join(__dirname, '..', '.env'), quiet: true });

export const SEED_PASSWORD = 'Artium123';

/** id cố định để chạy lại không sinh bản trùng */
const U = {
  admin: '00000000-0000-4000-a000-000000000001',
  collector: '00000000-0000-4000-a000-000000000002',
  newbie: '00000000-0000-4000-a000-000000000003',
  lan: '00000000-0000-4000-a000-000000000011',
  minh: '00000000-0000-4000-a000-000000000012',
  gallery: '00000000-0000-4000-a000-000000000013',
};

interface SeedUser {
  id: string;
  email: string;
  fullName: string;
  role: 'collector' | 'seller' | 'admin';
  city: string | null;
  interests: string[];
  onboarded: boolean;
}

const USERS: SeedUser[] = [
  {
    id: U.admin,
    email: 'admin@artium.vn',
    fullName: 'Quản trị Artium',
    role: 'admin',
    city: 'Hà Nội',
    interests: [],
    onboarded: true,
  },
  {
    id: U.collector,
    email: 'buyer@artium.vn',
    fullName: 'Lê Hoàng Anh',
    role: 'collector',
    city: 'TP. Hồ Chí Minh',
    interests: ['son-dau', 'phong-canh', 'truu-tuong'],
    onboarded: true,
  },
  {
    id: U.newbie,
    email: 'newbie@artium.vn',
    fullName: 'Người dùng mới',
    role: 'collector',
    city: null,
    interests: [],
    onboarded: false,
  },
  {
    id: U.lan,
    email: 'lan.nguyen@artium.vn',
    fullName: 'Nguyễn Thị Lan',
    role: 'seller',
    city: 'Hà Nội',
    interests: ['son-mai', 'lua'],
    onboarded: true,
  },
  {
    id: U.minh,
    email: 'minh.tran@artium.vn',
    fullName: 'Trần Đức Minh',
    role: 'seller',
    city: 'Đà Nẵng',
    interests: ['truu-tuong'],
    onboarded: true,
  },
  {
    id: U.gallery,
    email: 'gallery@artium.vn',
    fullName: 'Hanoi Art Space',
    role: 'seller',
    city: 'Hà Nội',
    interests: [],
    onboarded: true,
  },
];

interface SeedSeller {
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

const SELLERS: SeedSeller[] = [
  {
    userId: U.lan,
    profileId: '00000000-0000-4000-b000-000000000011',
    slug: 'nguyen-thi-lan',
    displayName: 'Nguyễn Thị Lan',
    type: 'individual',
    bio: 'Họa sĩ sơn mài và lụa, tốt nghiệp ĐH Mỹ thuật Việt Nam. Cảm hứng từ phố cổ và làng quê Bắc Bộ.',
    location: 'Hà Nội',
    verified: true,
    featured: true,
    website: 'https://example.com/nguyen-thi-lan',
  },
  {
    userId: U.minh,
    profileId: '00000000-0000-4000-b000-000000000012',
    slug: 'tran-duc-minh',
    displayName: 'Trần Đức Minh',
    type: 'individual',
    bio: 'Vẽ trừu tượng bằng acrylic và chất liệu hỗn hợp, lấy cảm hứng từ biển miền Trung.',
    location: 'Đà Nẵng',
    verified: false,
    featured: false,
  },
  {
    userId: U.gallery,
    profileId: '00000000-0000-4000-b000-000000000013',
    slug: 'hanoi-art-space',
    displayName: 'Hanoi Art Space',
    type: 'gallery',
    bio: 'Không gian trưng bày nghệ thuật đương đại tại trung tâm Hà Nội.',
    location: 'Hoàn Kiếm, Hà Nội',
    verified: true,
    featured: true,
    website: 'https://example.com/hanoi-art-space',
  },
];

type Status = 'draft' | 'published' | 'sold_out' | 'archived';
interface SeedArtwork {
  seller: string;
  title: string;
  description: string;
  year: number;
  medium: string;
  w: number;
  h: number;
  d?: number;
  unit?: 'cm' | 'in';
  framed?: boolean;
  listing: 'for_sale' | 'inquire' | 'display_only';
  price?: number;
  qty?: number;
  sold?: number;
  offers?: boolean;
  status: Status;
  folder?: string;
  tags: string[];
  images: number;
}

const ARTWORKS: SeedArtwork[] = [
  {
    seller: U.lan,
    title: 'Phố cổ mùa thu',
    description: 'Góc phố Hàng Mã trong nắng thu, sơn mài vóc nhiều lớp.',
    year: 2024,
    medium: 'Sơn mài trên vóc',
    w: 80,
    h: 60,
    framed: true,
    listing: 'for_sale',
    price: 25_000_000,
    status: 'published',
    folder: 'Phố cổ',
    tags: ['son-mai', 'do-thi', 'duong-dai'],
    images: 3,
  },
  {
    seller: U.lan,
    title: 'Ngõ nhỏ Hàng Bạc',
    description: 'Ngõ nhỏ buổi sớm, ánh vàng son mài.',
    year: 2023,
    medium: 'Sơn mài',
    w: 60,
    h: 60,
    listing: 'for_sale',
    price: 18_000_000,
    status: 'published',
    folder: 'Phố cổ',
    tags: ['son-mai', 'do-thi'],
    images: 2,
  },
  {
    seller: U.lan,
    title: 'Thiếu nữ bên hoa sen',
    description: 'Lụa vẽ thiếu nữ áo dài trắng bên đầm sen.',
    year: 2024,
    medium: 'Màu nước trên lụa',
    w: 50,
    h: 70,
    framed: true,
    listing: 'for_sale',
    price: 32_000_000,
    offers: true,
    status: 'published',
    folder: 'Lụa',
    tags: ['lua', 'chan-dung', 'hoa'],
    images: 2,
  },
  {
    seller: U.lan,
    title: 'Làng quê Bắc Bộ',
    description: 'Cổng làng, cây đa, mái đình.',
    year: 2022,
    medium: 'Sơn mài',
    w: 120,
    h: 80,
    listing: 'for_sale',
    price: 45_000_000,
    status: 'sold_out',
    sold: 1,
    folder: 'Phố cổ',
    tags: ['son-mai', 'phong-canh', 'dan-gian'],
    images: 2,
  },
  {
    seller: U.lan,
    title: 'Phác thảo chợ Đồng Xuân',
    description: 'Bản nháp chưa hoàn thiện.',
    year: 2025,
    medium: 'Chì than',
    w: 42,
    h: 30,
    listing: 'for_sale',
    status: 'draft',
    tags: ['chi-than', 'do-thi'],
    images: 1,
  },
  {
    seller: U.minh,
    title: 'Sóng',
    description: 'Chuyển động của biển Mỹ Khê qua những mảng màu xanh.',
    year: 2024,
    medium: 'Acrylic trên toan',
    w: 100,
    h: 100,
    d: 4,
    unit: 'in',
    listing: 'for_sale',
    price: 15_000_000,
    status: 'published',
    folder: 'Biển',
    tags: ['acrylic', 'truu-tuong', 'bien'],
    images: 2,
  },
  {
    seller: U.minh,
    title: 'Hoàng hôn Sơn Trà',
    description: 'Cam, tím và xanh đan nhau trên bán đảo Sơn Trà.',
    year: 2024,
    medium: 'Acrylic',
    w: 90,
    h: 60,
    listing: 'for_sale',
    price: 12_500_000,
    qty: 3,
    status: 'published',
    folder: 'Biển',
    tags: ['acrylic', 'phong-canh', 'bien'],
    images: 1,
  },
  {
    seller: U.minh,
    title: 'Nhịp điệu #7',
    description: 'Chuỗi tác phẩm trừu tượng về nhịp sống đô thị.',
    year: 2025,
    medium: 'Chất liệu hỗn hợp',
    w: 70,
    h: 90,
    listing: 'inquire',
    status: 'published',
    tags: ['chat-lieu-hon-hop', 'truu-tuong', 'toi-gian'],
    images: 2,
  },
  {
    seller: U.minh,
    title: 'Tĩnh vật bình gốm',
    description: 'Bài tập tĩnh vật thời sinh viên.',
    year: 2018,
    medium: 'Sơn dầu',
    w: 40,
    h: 50,
    listing: 'display_only',
    status: 'archived',
    tags: ['son-dau', 'tinh-vat'],
    images: 1,
  },
  {
    seller: U.gallery,
    title: 'Mẹ và con',
    description: 'Tranh sơn dầu khổ lớn của họa sĩ khách mời.',
    year: 2021,
    medium: 'Sơn dầu trên toan',
    w: 150,
    h: 120,
    d: 5,
    framed: true,
    listing: 'inquire',
    status: 'published',
    folder: 'Triển lãm 2025',
    tags: ['son-dau', 'con-nguoi', 'hien-thuc'],
    images: 2,
  },
  {
    seller: U.gallery,
    title: 'Tranh in Đông Hồ — Đám cưới chuột',
    description: 'Bản in khắc gỗ trên giấy điệp, ấn bản giới hạn.',
    year: 2020,
    medium: 'Tranh in khắc gỗ',
    w: 40,
    h: 30,
    listing: 'for_sale',
    price: 3_500_000,
    qty: 20,
    sold: 6,
    status: 'published',
    folder: 'Tranh in',
    tags: ['tranh-in', 'dan-gian', 'dong-vat'],
    images: 1,
  },
  {
    seller: U.gallery,
    title: 'Tĩnh lặng',
    description: 'Tác phẩm trưng bày, không bán.',
    year: 2019,
    medium: 'Gốm men rạn',
    w: 30,
    h: 45,
    d: 30,
    listing: 'display_only',
    status: 'published',
    folder: 'Triển lãm 2025',
    tags: ['gom', 'toi-gian', 'tam-linh'],
    images: 2,
  },
];

/**
 * Bộ dữ liệu lớn sinh tự động (seed-bulk.ts): ~20 nghệ sĩ / gallery, ~12 nhà sưu tầm, ~110 tác phẩm,
 * moment và sự kiện. Đặt SEED_BULK=0 để chỉ seed bộ nhỏ ở trên.
 */
const BULK = process.env.SEED_BULK === '0' ? null : buildBulk();
if (BULK) {
  USERS.push(...BULK.users);
  SELLERS.push(...BULK.sellers);
  ARTWORKS.push(...BULK.artworks);
}

const seedUuid = (prefix: string, i: number, j = 0) =>
  `00000000-0000-4000-${prefix}${String(j).padStart(3, '0')}-${String(i).padStart(12, '0')}`;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Thiếu ${name} trong be/.env`);
  return v;
}

async function seedIdentity(db: QueryRunner): Promise<void> {
  const emails = USERS.map((u) => u.email);
  const ids = USERS.map((u) => u.id);
  await db.query('BEGIN');
  try {
    await db.query(
      `DELETE FROM users WHERE id = ANY($1) OR lower(email) = ANY($2)`,
      [ids, emails],
    );
    const passwordHash = await hash(SEED_PASSWORD, { type: 2 }); // 2 = argon2id
    for (const u of USERS) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, full_name, role, status, email_verified_at,
                            city, interests, onboarding_completed_at)
         VALUES ($1, $2, $3, $4, $5::user_role, 'active', now(), $6, $7, $8)`,
        [
          u.id,
          u.email,
          passwordHash,
          u.fullName,
          u.role,
          u.city,
          u.interests,
          u.onboarded ? new Date() : null,
        ],
      );
    }
    for (const s of SELLERS) {
      await db.query(
        `INSERT INTO seller_profiles (id, user_id, slug, display_name, profile_type, bio, location,
                                      verification_status, verified_at, is_featured)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          s.profileId,
          s.userId,
          s.slug,
          s.displayName,
          s.type,
          s.bio,
          s.location,
          s.verified ? 'verified' : 'unverified',
          s.verified ? new Date() : null,
          s.featured,
        ],
      );
      if (s.website) {
        await db.query(
          `INSERT INTO seller_websites (seller_profile_id, title, url) VALUES ($1, 'Portfolio', $2)`,
          [s.profileId, s.website],
        );
      }
    }
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

interface UploadedImage {
  publicId: string;
  version: number;
  format: string;
  width: number;
  height: number;
  bytes: number;
}

/** Kích thước ảnh mẫu: xen kẽ dọc, ngang, vuông. */
const SEED_SIZES: [number, number][] = [
  [1200, 1600],
  [1600, 1200],
  [1200, 1800],
  [1400, 1400],
  [1200, 1500],
  [1600, 1000],
  [1000, 1600],
];

/** Tải ảnh mẫu (picsum.photos) lên Cloudinary; Cloudinary tự kéo ảnh từ URL. */
async function uploadImages(
  sellerId: string,
  artworkIdx: number,
  count: number,
): Promise<UploadedImage[]> {
  const folder = `${process.env.CLOUDINARY_FOLDER || 'artium'}/artworks/${sellerId}`;
  const out: UploadedImage[] = [];
  for (let j = 0; j < count; j++) {
    const publicId = `${folder}/seed-${artworkIdx}-${j}`;
    // Mỗi tác phẩm một tỉ lệ (dọc / ngang / vuông) để lưới masonry trang Khám phá so le như Figma
    const [w, h] = SEED_SIZES[(artworkIdx + j) % SEED_SIZES.length];
    const r = (await cloudinary.uploader.upload(
      `https://picsum.photos/seed/artium-${artworkIdx}-${j}/${w}/${h}`,
      {
        public_id: publicId,
        overwrite: true,
        invalidate: true,
        resource_type: 'image',
      },
    )) as {
      public_id: string;
      version: number;
      format: string;
      width: number;
      height: number;
      bytes: number;
    };
    out.push({
      publicId: r.public_id,
      version: r.version,
      format: r.format,
      width: r.width,
      height: r.height,
      bytes: r.bytes,
    });
  }
  return out;
}

async function seedCatalog(
  db: QueryRunner,
): Promise<{ withImages: boolean; published: number; drafts: number }> {
  const sellerIds = SELLERS.map((s) => s.userId);
  const withImages = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET,
  );
  if (withImages) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
  }

  // Tải ảnh trước khi mở transaction (gọi mạng lâu)
  const images = new Map<number, UploadedImage[]>();
  if (withImages) {
    // Tải song song 6 tác phẩm một lúc cho nhanh (bộ lớn có hơn 100 tác phẩm)
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < ARTWORKS.length) {
        const i = next++;
        const a = ARTWORKS[i];
        images.set(i, await uploadImages(a.seller, i + 1, a.images));
        process.stdout.write(`  ảnh ${++done}/${ARTWORKS.length} tác phẩm\r`);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    process.stdout.write('\n');
  }

  const tagRows: { id: string; slug: string }[] = await db.query(
    `SELECT id, slug FROM tags WHERE seller_id IS NULL`,
  );
  const tagId = new Map(tagRows.map((t) => [t.slug, t.id]));

  let published = 0;
  let drafts = 0;
  await db.query('BEGIN');
  try {
    await db.query(
      `DELETE FROM artwork_reservations WHERE artwork_id IN (SELECT id FROM artworks WHERE seller_id = ANY($1))`,
      [sellerIds],
    );
    await db.query(`DELETE FROM artworks WHERE seller_id = ANY($1)`, [
      sellerIds,
    ]);
    await db.query(`DELETE FROM artwork_folders WHERE seller_id = ANY($1)`, [
      sellerIds,
    ]);
    await db.query(`DELETE FROM tags WHERE seller_id = ANY($1)`, [sellerIds]);
    await db.query(`DELETE FROM seller_summaries WHERE seller_id = ANY($1)`, [
      sellerIds,
    ]);

    for (const s of SELLERS) {
      await db.query(
        `INSERT INTO seller_summaries (seller_id, slug, display_name, avatar_url, is_verified, updated_at)
         VALUES ($1, $2, $3, NULL, $4, now())`,
        [s.userId, s.slug, s.displayName, s.verified],
      );
    }

    // Thư mục: mỗi seller một nhóm, đánh số theo thứ tự xuất hiện
    const folderId = new Map<string, string>();
    let fi = 0;
    for (const a of ARTWORKS) {
      if (!a.folder) continue;
      const key = `${a.seller}/${a.folder}`;
      if (folderId.has(key)) continue;
      const id = seedUuid('8', ++fi); // nhóm 4 phải bắt đầu bằng 8|9|a|b mới là UUID hợp lệ
      const pos = [...folderId.keys()].filter((k) =>
        k.startsWith(a.seller),
      ).length;
      await db.query(
        `INSERT INTO artwork_folders (id, seller_id, name, position) VALUES ($1, $2, $3, $4)`,
        [id, a.seller, a.folder, pos],
      );
      folderId.set(key, id);
    }

    for (const [i, a] of ARTWORKS.entries()) {
      const id = seedUuid('9', i + 1);
      const imgs = images.get(i) ?? [];
      // Không có ảnh thì không đủ điều kiện hiển thị → hạ xuống bản nháp
      const isPublicStatus =
        a.status === 'published' || a.status === 'sold_out';
      const status: Status =
        isPublicStatus && imgs.length === 0 ? 'draft' : a.status;
      const qty = a.qty ?? 1;
      const available = Math.max(0, qty - (a.sold ?? 0));
      const daysAgo = (ARTWORKS.length - i) * 3;
      await db.query(
        `INSERT INTO artworks (id, seller_id, folder_id, title, description, creator_name, creation_year, medium,
            width_cm, height_cm, depth_cm, dimension_unit, is_framed, listing_type, price,
            quantity_total, quantity_available, allow_offers, status, published_at, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
                 now() - make_interval(days => $21), now() - make_interval(days => $21))`,
        [
          id,
          a.seller,
          a.folder ? folderId.get(`${a.seller}/${a.folder}`) : null,
          a.title,
          a.description,
          SELLERS.find((s) => s.userId === a.seller)!.displayName,
          a.year,
          a.medium,
          a.w,
          a.h,
          a.d ?? null,
          a.unit ?? 'cm',
          a.framed ?? false,
          a.listing,
          a.listing === 'display_only' ? null : (a.price ?? null),
          qty,
          available,
          a.offers ?? false,
          status,
          status === 'published' || status === 'sold_out'
            ? new Date(Date.now() - daysAgo * 86_400_000)
            : null,
          daysAgo,
        ],
      );
      for (const [pos, img] of imgs.entries()) {
        await db.query(
          `INSERT INTO artwork_images (artwork_id, public_id, version, format, width, height, bytes, position)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            id,
            img.publicId,
            img.version,
            img.format,
            img.width,
            img.height,
            img.bytes,
            pos,
          ],
        );
      }
      for (const slug of a.tags) {
        const t = tagId.get(slug);
        if (!t)
          throw new Error(
            `Không có tag hệ thống "${slug}" — đã chạy migrate catalog chưa?`,
          );
        await db.query(
          `INSERT INTO artwork_tags (artwork_id, tag_id) VALUES ($1, $2)`,
          [id, t],
        );
      }
      if (status === 'published' || status === 'sold_out') published++;
      else if (status === 'draft') drafts++;
    }

    // Một tag riêng của nghệ sĩ Lan
    await db.query(
      `INSERT INTO tags (seller_id, category, name, slug) VALUES ($1, 'subject', 'Phố cổ Hà Nội', 'pho-co-ha-noi')`,
      [U.lan],
    );
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
  return { withImages, published, drafts };
}

const IMG_FULL = 'c_limit,w_2400,f_auto,q_auto';
const IMG_THUMB = 'c_fill,w_400,h_400,g_auto,f_auto,q_auto';

/**
 * Moment mẫu (ảnh) cho nghệ sĩ, dùng lại ảnh tác phẩm mẫu đã có trên Cloudinary.
 * media_public_id là id giả (seed/...) để xóa moment mẫu KHÔNG xóa nhầm ảnh của tác phẩm.
 * Không seed video (cần upload thật).
 */
async function seedMoments(
  catalog: DataSource,
  social: QueryRunner,
): Promise<void> {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  await social.query(
    `DELETE FROM moments WHERE id::text LIKE '00000000-0000-4000-b%'`,
  );
  const covers = (await catalog.query(
    `SELECT a.id, a.seller_id, i.public_id, i.version
       FROM artworks a
       JOIN LATERAL (SELECT public_id, version FROM artwork_images
                      WHERE artwork_id = a.id ORDER BY position LIMIT 1) i ON true
      WHERE a.seller_id = ANY($1) AND a.status IN ('published', 'sold_out') AND a.deleted_at IS NULL
      ORDER BY a.created_at`,
    [[U.lan, U.minh, ...(BULK?.artists ?? [])]],
  )) as { id: string; seller_id: string; public_id: string; version: number }[];
  if (!cloud || covers.length === 0) {
    console.log(
      '  Bỏ qua moment mẫu: chưa có tác phẩm công khai kèm ảnh (cần CLOUDINARY_*).',
    );
    return;
  }
  const lan = covers.filter((c) => c.seller_id === U.lan);
  const minh = covers.filter((c) => c.seller_id === U.minh);
  const url = (c: { public_id: string; version: number }, t: string) =>
    `https://res.cloudinary.com/${cloud}/image/upload/${t}/v${c.version}/${c.public_id}`;
  const H = 3600 * 1000;
  const now = Date.now();
  const plan = [
    {
      user: U.lan,
      cover: lan[0],
      caption: 'Buổi chiều trong xưởng vẽ',
      ago: 2 * H,
      attach: true,
    },
    {
      user: U.lan,
      cover: lan[1],
      caption: 'Chuẩn bị cho triển lãm tháng sau',
      ago: 0.5 * H,
      attach: false,
    },
    {
      user: U.lan,
      cover: lan[2],
      caption: 'Moment cũ (đã hết hạn)',
      ago: 30 * H,
      attach: false,
    },
    {
      user: U.minh,
      cover: minh[0],
      caption: 'Phác thảo mới',
      ago: 5 * H,
      attach: true,
    },
    // Nghệ sĩ sinh thêm: 1–3 moment còn hạn, ảnh lấy từ tác phẩm của chính họ
    ...[...(BULK?.momentCaptions ?? new Map<string, string[]>())].flatMap(
      ([user, captions], ai) => {
        const own = covers.filter((c) => c.seller_id === user);
        return captions.map((caption, k) => ({
          user,
          cover: own[k % Math.max(own.length, 1)],
          caption,
          ago: (((ai * 5 + k * 7) % 22) + 0.5) * H,
          attach: k === 0,
        }));
      },
    ),
  ].filter((p) => p.cover);

  for (const [i, p] of plan.entries()) {
    const id = seedUuid('b', i + 1);
    const created = new Date(now - p.ago);
    await social.query(
      `INSERT INTO moments (id, user_id, caption, media_url, media_public_id, media_type, thumbnail_url,
                            expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, 'image', $6, $7, $8)`,
      [
        id,
        p.user,
        p.caption,
        url(p.cover, IMG_FULL),
        `seed/moments/${id}`,
        url(p.cover, IMG_THUMB),
        new Date(created.getTime() + 24 * H),
        created,
      ],
    );
    if (p.attach) {
      await social.query(
        `INSERT INTO moment_artworks (moment_id, artwork_id, display_order) VALUES ($1, $2, 0)`,
        [id, p.cover.id],
      );
    }
  }
  const expired = plan.filter((p) => p.ago >= 24 * H).length;
  console.log(`  ${plan.length} moment mẫu (${expired} đã hết hạn)`);
}

/** Commerce có thể chưa được migrate — không làm hỏng cả seed. */
async function syncCommerce(
  identity: DataSource,
  catalog: DataSource,
): Promise<void> {
  const url = process.env.COMMERCE_DATABASE_URL;
  if (!url) {
    console.log('  ⚠ Bỏ qua: chưa có COMMERCE_DATABASE_URL trong be/.env');
    return;
  }
  const ds = await new DataSource({ type: 'postgres', url }).initialize();
  const qr = ds.createQueryRunner();
  try {
    const r = await syncCommerceProjections(identity, catalog, qr);
    console.log(
      `  ${r.sellers} nghệ sĩ, ${r.artworks} tác phẩm (${r.purchasable} đang mở bán)`,
    );
  } catch (e) {
    console.log(
      `  ⚠ Không đồng bộ được commerce (đã chạy "npm run migrate" chưa?): ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await qr.release();
    await ds.destroy();
  }
}

/** Social có thể chưa được migrate (DB khác / chưa chạy) — không làm hỏng cả seed. */
async function syncSocial(
  identity: DataSource,
  catalog: DataSource,
): Promise<void> {
  const url = process.env.SOCIAL_DATABASE_URL;
  if (!url) {
    console.log('  ⚠ Bỏ qua: chưa có SOCIAL_DATABASE_URL trong be/.env');
    return;
  }
  const socialDs = await new DataSource({ type: 'postgres', url }).initialize();
  const social = socialDs.createQueryRunner();
  try {
    const s = await syncSocialProjections(identity, catalog, social);
    console.log(
      `  ${s.users} người dùng, ${s.artworks} tác phẩm (${s.publicArtworks} công khai)`,
    );
    await seedMoments(catalog, social);
  } catch (e) {
    console.log(
      `  ⚠ Không đồng bộ được social (đã chạy "npm run migrate" chưa?): ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await social.release();
    await socialDs.destroy();
  }
}

/** Crm có thể chưa được migrate — không làm hỏng cả seed. */
async function syncCrm(
  identity: DataSource,
  catalog: DataSource,
): Promise<void> {
  const url = process.env.CRM_DATABASE_URL;
  if (!url) {
    console.log('  ⚠ Bỏ qua: chưa có CRM_DATABASE_URL trong be/.env');
    return;
  }
  const open = async (k: string) =>
    process.env[k]
      ? new DataSource({ type: 'postgres', url: process.env[k] }).initialize()
      : null;
  const ds = await new DataSource({ type: 'postgres', url }).initialize();
  const commerce = await open('COMMERCE_DATABASE_URL').catch(() => null);
  const social = await open('SOCIAL_DATABASE_URL').catch(() => null);
  const qr = ds.createQueryRunner();
  try {
    const r = await syncCrmProjections(identity, catalog, commerce, social, qr);
    console.log(
      `  ${r.users} người dùng, ${r.artworks} tác phẩm, ${r.buyers} khách đã mua`,
    );
    await seedCrm(qr);
  } catch (e) {
    console.log(
      `  ⚠ Không đồng bộ được crm (đã chạy "npm run migrate" chưa?): ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await qr.release();
    await Promise.all([ds, commerce, social].map((d) => d?.destroy()));
  }
}

/**
 * Dữ liệu CRM mẫu cho nghệ sĩ Lan: khách (có nhãn), 1 nhóm tĩnh + 1 nhóm theo điều kiện,
 * 1 chiến dịch email nháp, 1 phòng xem riêng (in link ra). Chạy sau khi đồng bộ; xóa rồi tạo lại mỗi lần seed.
 */
async function seedCrm(crm: QueryRunner): Promise<void> {
  const id = (j: number, i: number) => seedUuid('a', i, 700 + j);
  const day = 86_400_000;
  const ago = (d: number) => new Date(Date.now() - d * day);
  await crm.query(
    `DELETE FROM contacts WHERE id::text LIKE '00000000-0000-4000-a7%'`,
  );
  await crm.query(
    `DELETE FROM segments WHERE id::text LIKE '00000000-0000-4000-a7%'`,
  );
  await crm.query(
    `DELETE FROM email_campaigns WHERE id::text LIKE '00000000-0000-4000-a7%'`,
  );
  await crm.query(
    `DELETE FROM private_views WHERE id::text LIKE '00000000-0000-4000-a7%'`,
  );

  // [email, tên, SĐT, nguồn, nhãn, số đơn, tổng chi, mua cách đây (ngày), thêm cách đây (ngày)]
  const contacts: [
    string,
    string,
    string | null,
    string,
    string[],
    number,
    number,
    number | null,
    number,
  ][] = [
    [
      'thu.ha@example.com',
      'Đỗ Thu Hà',
      '0912345678',
      'purchase',
      ['vip', 'sơn mài'],
      4,
      86_000_000,
      6,
      210,
    ],
    [
      'quang.vu@example.com',
      'Vũ Đức Quang',
      null,
      'purchase',
      ['vip'],
      2,
      54_000_000,
      40,
      160,
    ],
    [
      'mai.anh@example.com',
      'Lê Mai Anh',
      '0987654321',
      'event',
      ['triển lãm'],
      0,
      0,
      null,
      30,
    ],
    [
      'hoang.long@example.com',
      'Phạm Hoàng Long',
      null,
      'inquiry',
      ['tiềm năng'],
      0,
      0,
      null,
      12,
    ],
    [
      'linh.chi@example.com',
      'Ngô Linh Chi',
      null,
      'import',
      ['triển lãm', 'tiềm năng'],
      1,
      12_500_000,
      95,
      120,
    ],
    [
      'bao.ngoc@example.com',
      'Trần Bảo Ngọc',
      null,
      'manual',
      [],
      0,
      0,
      null,
      3,
    ],
  ];
  for (const [i, c] of contacts.entries()) {
    await crm.query(
      `INSERT INTO contacts (id, seller_id, email, full_name, phone, source, tags, total_orders, total_spent, last_order_at, created_at, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (seller_id, email) DO NOTHING`,
      [
        id(1, i + 1),
        U.lan,
        c[0],
        c[1],
        c[2],
        c[3],
        c[4],
        c[5],
        c[6],
        c[7] === null ? null : ago(c[7]),
        ago(c[8]),
        i === 0 ? 'Thích tranh khổ lớn, hay mua dịp cuối năm.' : null,
      ],
    );
  }
  await crm.query(
    `INSERT INTO segments (id, seller_id, name, type) VALUES ($1, $2, 'Khách VIP', 'static')`,
    [id(2, 1), U.lan],
  );
  await crm.query(
    `INSERT INTO segment_members (segment_id, contact_id)
     SELECT $1, id FROM contacts WHERE seller_id = $2 AND 'vip' = ANY(tags)`,
    [id(2, 1), U.lan],
  );
  await crm.query(
    `INSERT INTO segments (id, seller_id, name, type, rules) VALUES ($1, $2, 'Mua trong 60 ngày', 'dynamic', $3)`,
    [
      id(2, 2),
      U.lan,
      JSON.stringify([{ field: 'last_order_days', op: 'lte', value: 60 }]),
    ],
  );
  await crm.query(
    `INSERT INTO segment_members (segment_id, contact_id)
     SELECT $1, id FROM contacts WHERE seller_id = $2 AND last_order_at >= now() - interval '60 days'`,
    [id(2, 2), U.lan],
  );
  await crm.query(
    `UPDATE segments s SET member_count = (SELECT COUNT(*) FROM segment_members m WHERE m.segment_id = s.id),
       last_computed_at = now() WHERE s.seller_id = $1`,
    [U.lan],
  );
  await crm.query(
    `INSERT INTO email_campaigns (id, seller_id, name, subject, body_html)
     VALUES ($1, $2, 'Bộ sưu tập Thu 2026', 'Ra mắt bộ tranh sơn mài mùa thu',
       '<p style="margin:0 0 12px;line-height:1.6">Chào bạn,</p><p style="margin:0 0 12px;line-height:1.6">Mình vừa hoàn thành loạt tranh sơn mài mới về phố cổ Hà Nội. Khách thân thiết được xem trước một tuần.</p><p style="margin:0 0 12px;line-height:1.6">Xem tại: <a href="http://localhost:5173/artists/nguyen-thi-lan">http://localhost:5173/artists/nguyen-thi-lan</a></p>')`,
    [id(3, 1), U.lan],
  );
  await crm.query(
    `INSERT INTO campaign_segments (campaign_id, segment_id) VALUES ($1, $2)`,
    [id(3, 1), id(2, 1)],
  );

  // Phòng xem riêng: token tính giống CrmLinks (HMAC CRM_LINK_SECRET)
  const secret = process.env.CRM_LINK_SECRET || 'dev-crm-link-secret-change-me';
  const pvId = id(4, 1);
  const token = createHmac('sha256', secret)
    .update(`pv.${pvId}.1`)
    .digest('base64url')
    .slice(0, 43);
  await crm.query(
    `INSERT INTO private_views (id, seller_id, title, description, access_token_hash, expires_at)
     VALUES ($1, $2, 'Xem trước: Sơn mài phố cổ', 'Bộ tác phẩm chọn riêng cho khách thân thiết trước ngày mở bán.', $3, $4)`,
    [
      pvId,
      U.lan,
      createHash('sha256').update(token).digest('hex'),
      new Date(Date.now() + 30 * day),
    ],
  );
  // Mọi tác phẩm chưa gỡ của Lan (kể cả nháp: phòng xem riêng dùng để cho khách xem trước khi mở bán)
  await crm.query(
    `INSERT INTO private_view_artworks (private_view_id, artwork_id, display_order)
     SELECT $1, artwork_id, ROW_NUMBER() OVER (ORDER BY title) - 1
       FROM artwork_summaries WHERE seller_id = $2 AND status NOT IN ('archived', 'deleted')`,
    [pvId, U.lan],
  );
  await crm.query(
    `INSERT INTO private_view_invitees (private_view_id, contact_id, email)
     SELECT $1, id, email FROM contacts WHERE seller_id = $2 AND 'vip' = ANY(tags)`,
    [pvId, U.lan],
  );
  const web = (process.env.WEB_ORIGIN || 'http://localhost:5173').replace(
    /\/$/,
    '',
  );
  console.log(`  Phòng xem riêng mẫu: ${web}/pv/${token}`);
}

/**
 * Bình luận mẫu trên tác phẩm "Phố cổ mùa thu": 4 bình luận gốc + 2 trả lời (1 của nghệ sĩ).
 * Ghi thẳng social_db, rồi cập nhật artworks.comment_count ở catalog_db cho khớp.
 */
async function seedComments(catalogDs: DataSource): Promise<void> {
  const url = process.env.SOCIAL_DATABASE_URL;
  if (!url) {
    console.log('  ⚠ Bỏ qua: chưa có SOCIAL_DATABASE_URL trong be/.env');
    return;
  }
  const idx = ARTWORKS.findIndex((a) => a.title === 'Phố cổ mùa thu');
  const artworkId = seedUuid('9', idx + 1);
  const socialDs = await new DataSource({ type: 'postgres', url }).initialize();
  try {
    const cid = (i: number) => seedUuid('b', i);
    const ago = (min: number) => new Date(Date.now() - min * 60_000);
    // [id, user, parent, nội dung, số phút trước]
    const rows: [number, string, number | null, string, number][] = [
      [
        1,
        U.collector,
        null,
        'Màu sơn mài thu rất ấm, nhìn mãi không chán.',
        600,
      ],
      [
        2,
        U.minh,
        null,
        'Bố cục góc phố Hàng Mã rất có hồn.\nBạn vẽ mất bao lâu vậy?',
        420,
      ],
      [
        3,
        U.gallery,
        null,
        'Tác phẩm đẹp, bên mình muốn trao đổi thêm về triển lãm.',
        300,
      ],
      [4, U.collector, null, 'Mong sớm có bản in nhỏ để treo phòng khách.', 90],
      [
        5,
        U.lan,
        2,
        'Cảm ơn bạn, mình làm khoảng 3 tuần với nhiều lớp sơn.',
        360,
      ],
      [6, U.collector, 2, 'Công phu quá, tuyệt vời!', 200],
    ];
    const q = socialDs.createQueryRunner();
    await q.startTransaction();
    try {
      await q.query(
        `DELETE FROM comments WHERE target_type = 'artwork' AND target_id = $1`,
        [artworkId],
      );
      for (const [i, user, parent, content, min] of rows) {
        await q.query(
          `INSERT INTO comments (id, user_id, target_type, target_id, target_owner_id, parent_id, content, created_at)
           VALUES ($1, $2, 'artwork', $3, $4, $5, $6, $7)`,
          [
            cid(i),
            user,
            artworkId,
            U.lan,
            parent ? cid(parent) : null,
            content,
            ago(min),
          ],
        );
      }
      await q.query(
        `UPDATE comments c SET reply_count =
           (SELECT count(*) FROM comments r WHERE r.parent_id = c.id AND r.deleted_at IS NULL)
         WHERE c.target_id = $1 AND c.parent_id IS NULL`,
        [artworkId],
      );
      await q.commitTransaction();
    } catch (e) {
      await q.rollbackTransaction();
      throw e;
    } finally {
      await q.release();
    }
    await catalogDs.query(
      `UPDATE artworks SET comment_count = $2 WHERE id = $1`,
      [artworkId, rows.length],
    );
    console.log(`  ${rows.length} bình luận trên "Phố cổ mùa thu"`);
  } catch (e) {
    console.log(
      `  ⚠ Không tạo được bình luận mẫu (đã chạy "npm run migrate" chưa?): ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await socialDs.destroy();
  }
}
/**
 * Lượt tym mẫu: mỗi tác phẩm đã đăng có 0–4 lượt từ các tài khoản mẫu (không tính chủ tác phẩm).
 * Ghi thẳng social_db, rồi cập nhật artworks.like_count ở catalog_db cho khớp.
 */
async function seedReactions(catalogDs: DataSource): Promise<void> {
  const url = process.env.SOCIAL_DATABASE_URL;
  if (!url) return;
  const works = await catalogDs.query<{ id: string; seller_id: string }[]>(
    `SELECT id, seller_id FROM artworks
      WHERE status IN ('published', 'sold_out') AND id::text LIKE '00000000-0000-4000-9000-%'
      ORDER BY id`,
  );
  const fans = [
    U.collector,
    U.minh,
    U.gallery,
    U.newbie,
    U.lan,
    ...(BULK ? [...BULK.collectors, ...BULK.artists] : []),
  ];
  const socialDs = await new DataSource({ type: 'postgres', url }).initialize();
  try {
    let total = 0;
    for (const [i, w] of works.entries()) {
      const others = fans.filter((u) => u !== w.seller_id);
      // Bộ nhỏ giữ như cũ; có bộ lớn thì số tym trải rộng hơn (có tác phẩm "Nổi bật")
      const likers = BULK
        ? others.filter(
            (_, k) =>
              (k * 7 + i * 3) % others.length < likeCount(i, others.length),
          )
        : others.slice(0, (i * 3) % 5);
      await socialDs.query(
        `DELETE FROM reactions WHERE target_type = 'artwork' AND target_id = $1`,
        [w.id],
      );
      for (const u of likers) {
        await socialDs.query(
          `INSERT INTO reactions (user_id, target_type, target_id, target_owner_id)
           VALUES ($1, 'artwork', $2, $3)`,
          [u, w.id, w.seller_id],
        );
      }
      await catalogDs.query(
        `UPDATE artworks SET like_count = $2 WHERE id = $1`,
        [w.id, likers.length],
      );
      total += likers.length;
    }
    console.log(`  ${total} lượt tym trên ${works.length} tác phẩm`);
  } catch (e) {
    console.log(
      `  ⚠ Không tạo được lượt tym mẫu (đã chạy "npm run migrate" chưa?): ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await socialDs.destroy();
  }
}

/**
 * Quan hệ theo dõi mẫu: buyer@artium.vn theo dõi lan.nguyen và minh.tran;
 * hai nghệ sĩ theo dõi lẫn nhau.
 */
async function seedFollows(): Promise<void> {
  const url = process.env.SOCIAL_DATABASE_URL;
  if (!url) {
    console.log('  ⚠ Bỏ qua: chưa có SOCIAL_DATABASE_URL trong be/.env');
    return;
  }
  const socialDs = await new DataSource({ type: 'postgres', url }).initialize();
  try {
    const pairs: [string, string][] = [
      [U.collector, U.lan],
      [U.collector, U.minh],
      [U.lan, U.minh],
      [U.minh, U.lan],
      ...(BULK?.follows ?? []),
      // Vài người theo dõi lại các nghệ sĩ gốc để số liệu trang nghệ sĩ có ý nghĩa
      ...(BULK?.collectors
        .slice(0, 8)
        .map((c) => [c, U.lan] as [string, string]) ?? []),
      ...(BULK?.collectors
        .slice(3, 9)
        .map((c) => [c, U.minh] as [string, string]) ?? []),
    ];
    const ids = [
      U.collector,
      U.lan,
      U.minh,
      ...(BULK ? [...BULK.collectors, ...BULK.artists] : []),
    ];
    const q = socialDs.createQueryRunner();
    await q.startTransaction();
    try {
      await q.query(
        `DELETE FROM follows WHERE follower_id = ANY($1) AND followee_id = ANY($1)`,
        [ids],
      );
      for (const [i, [follower, followee]] of pairs.entries()) {
        await q.query(
          `INSERT INTO follows (follower_id, followee_id, created_at)
           VALUES ($1, $2, now() - ($3 || ' minutes')::interval)
           ON CONFLICT DO NOTHING`,
          [follower, followee, String((pairs.length - i) * 30)],
        );
      }
      await q.commitTransaction();
    } catch (e) {
      await q.rollbackTransaction();
      throw e;
    } finally {
      await q.release();
    }
    console.log(`  ${pairs.length} lượt theo dõi mẫu`);
  } catch (e) {
    console.log(
      `  ⚠ Không tạo được theo dõi mẫu (đã chạy "npm run migrate" chưa?): ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await socialDs.destroy();
  }
}

/**
 * Thông báo mẫu cho tài khoản nghệ sĩ (lan.nguyen) và người mua (buyer):
 * follow, tym tác phẩm, bình luận, trả lời.
 */
async function seedNotifications(): Promise<void> {
  const url = process.env.SOCIAL_DATABASE_URL;
  if (!url) return;
  const idx = ARTWORKS.findIndex((a) => a.title === 'Phố cổ mùa thu');
  const artworkId = seedUuid('9', idx + 1);
  const socialDs = await new DataSource({ type: 'postgres', url }).initialize();
  try {
    const ago = (min: number) => new Date(Date.now() - min * 60_000);
    const items: Array<{
      id: string;
      userId: string;
      actorId: string;
      type: string;
      targetType: string;
      targetId: string;
      title: string;
      body: string | null;
      data: Record<string, unknown>;
      readAt: Date | null;
      createdAt: Date;
    }> = [
      {
        id: seedUuid('d', 1),
        userId: U.lan,
        actorId: U.collector,
        type: 'social.followed',
        targetType: 'user',
        targetId: U.lan,
        title: 'Lê Hoàng Anh đã bắt đầu theo dõi bạn',
        body: null,
        data: { actorId: U.collector },
        readAt: ago(90),
        createdAt: ago(120),
      },
      {
        id: seedUuid('d', 2),
        userId: U.lan,
        actorId: U.collector,
        type: 'social.reaction.created',
        targetType: 'artwork',
        targetId: artworkId,
        title: 'Lê Hoàng Anh đã thích tác phẩm của bạn',
        body: 'Phố cổ mùa thu',
        data: { artworkId },
        readAt: null,
        createdAt: ago(45),
      },
      {
        id: seedUuid('d', 3),
        userId: U.lan,
        actorId: U.minh,
        type: 'social.comment.created',
        targetType: 'artwork',
        targetId: artworkId,
        title: 'Trần Đức Minh đã bình luận tác phẩm "Phố cổ mùa thu"',
        body: 'Bố cục góc phố Hàng Mã rất có hồn. Bạn vẽ mất bao lâu vậy?',
        data: { artworkId, commentId: seedUuid('b', 2) },
        readAt: null,
        createdAt: ago(15),
      },
      {
        id: seedUuid('d', 4),
        userId: U.minh,
        actorId: U.lan,
        type: 'social.comment.replied',
        targetType: 'comment',
        targetId: seedUuid('b', 2),
        title: 'Nguyễn Thị Lan đã trả lời bình luận của bạn',
        body: 'Cảm ơn bạn, mình làm khoảng 3 tuần với nhiều lớp sơn.',
        data: {
          artworkId,
          commentId: seedUuid('b', 5),
          parentId: seedUuid('b', 2),
        },
        readAt: null,
        createdAt: ago(10),
      },
    ];
    await socialDs.query(
      `DELETE FROM notifications WHERE id::text LIKE '00000000-0000-4000-d000-%'`,
    );
    for (const n of items) {
      await socialDs.query(
        `INSERT INTO notifications (id, user_id, actor_id, type, target_type, target_id, title, body, data, read_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
         ON CONFLICT DO NOTHING`,
        [
          n.id,
          n.userId,
          n.actorId,
          n.type,
          n.targetType,
          n.targetId,
          n.title,
          n.body,
          JSON.stringify(n.data),
          n.readAt,
          n.createdAt,
        ],
      );
    }
    console.log(`  ${items.length} thông báo mẫu`);
  } catch (e) {
    console.log(
      `  ⚠ Không tạo được thông báo mẫu (đã chạy "npm run migrate" chưa?): ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await socialDs.destroy();
  }
}

interface SeedEvent {
  organizer: string;
  title: string;
  type: string;
  description: string;
  starts: Date;
  ends: Date;
  location: {
    mode: 'offline' | 'online';
    venue?: string | null;
    address?: string | null;
    url?: string | null;
  };
  capacity: number | null;
}

/**
 * Sự kiện mẫu (social): triển lãm, khai mạc, workshop, talk online đã kín chỗ (để demo danh sách chờ)
 * và một sự kiện đã diễn ra. Ngày tính theo hôm chạy seed nên luôn là "sắp diễn ra".
 * Id dạng 00000000-0000-4000-a800-… (đăng ký: a810) => chạy lại seed chỉ thay đúng các dòng mẫu.
 */
async function seedEvents(catalogDs: DataSource): Promise<void> {
  const url = process.env.SOCIAL_DATABASE_URL;
  if (!url) {
    console.log('  ⚠ Bỏ qua: chưa có SOCIAL_DATABASE_URL trong be/.env');
    return;
  }
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const covers = cloud
    ? ((await catalogDs.query(
        `SELECT i.public_id, i.version
           FROM artworks a
           JOIN LATERAL (SELECT public_id, version FROM artwork_images
                          WHERE artwork_id = a.id ORDER BY position LIMIT 1) i ON true
          WHERE a.status IN ('published', 'sold_out') AND a.deleted_at IS NULL
          ORDER BY a.created_at`,
      )) as { public_id: string; version: number }[])
    : [];
  const cover = (i: number) => {
    const c = covers[i % Math.max(covers.length, 1)];
    return c
      ? `https://res.cloudinary.com/${cloud}/image/upload/c_fill,w_1280,h_720/v${c.version}/${c.public_id}`
      : null;
  };
  /** Ngày cách hôm nay `days` ngày, lúc `hour` giờ Việt Nam (UTC+7). */
  const at = (days: number, hour: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + days);
    d.setUTCHours(hour - 7, 0, 0, 0);
    return d;
  };
  const events: SeedEvent[] = [
    {
      organizer: U.lan,
      title: 'Triển lãm “Phố cổ trong sơn mài”',
      type: 'exhibition',
      description:
        'Mười hai tác phẩm sơn mài về phố cổ Hà Nội của họa sĩ Nguyễn Thị Lan. Vào cửa tự do, nghệ sĩ có mặt vào các buổi chiều cuối tuần.',
      starts: at(3, 9),
      ends: at(10, 18),
      location: {
        mode: 'offline',
        venue: 'Hanoi Art Space',
        address: '15 Hàng Bài, Hoàn Kiếm, Hà Nội',
      },
      capacity: null,
    },
    {
      organizer: U.gallery,
      title: 'Đêm khai mạc mùa triển lãm mới',
      type: 'opening',
      description:
        'Gặp gỡ các nghệ sĩ, nhạc acoustic và tiệc nhẹ mở màn mùa triển lãm tại Hanoi Art Space.',
      starts: at(5, 18),
      ends: at(5, 21),
      location: {
        mode: 'offline',
        venue: 'Hanoi Art Space',
        address: '15 Hàng Bài, Hoàn Kiếm, Hà Nội',
      },
      capacity: 80,
    },
    {
      organizer: U.minh,
      title: 'Workshop vẽ màu nước cho người mới',
      type: 'workshop',
      description:
        'Hai tiếng thực hành pha màu, vẽ phong cảnh đơn giản. Có sẵn giấy, màu và cọ.',
      starts: at(7, 9),
      ends: at(7, 11),
      location: {
        mode: 'offline',
        venue: 'Xưởng Trần Đức Minh',
        address: '42 Lê Lợi, Quận 1, TP. Hồ Chí Minh',
      },
      capacity: 12,
    },
    {
      organizer: U.lan,
      title: 'Talk online: Hành trình của một bức sơn mài',
      type: 'online',
      description:
        'Trò chuyện về các lớp sơn, mài và thếp vàng. Sự kiện đã kín chỗ — đăng ký để vào danh sách chờ.',
      starts: at(2, 20),
      ends: at(2, 21),
      location: { mode: 'online', url: 'https://meet.google.com/artium-demo' },
      capacity: 2,
    },
    {
      organizer: U.minh,
      title: 'Phác thảo ngoài trời ở hồ Gươm',
      type: 'workshop',
      description: 'Buổi ký họa ngoài trời đã diễn ra.',
      starts: at(-10, 7),
      ends: at(-10, 10),
      location: {
        mode: 'offline',
        venue: 'Bờ hồ Hoàn Kiếm',
        address: 'Đinh Tiên Hoàng, Hoàn Kiếm, Hà Nội',
      },
      capacity: null,
    },
  ];
  // [sự kiện, người đăng ký, số người đi cùng]
  const regs: [number, string, number][] = [
    [0, U.collector, 1],
    [1, U.collector, 2],
    [1, U.lan, 1],
    [3, U.collector, 1],
    [3, U.minh, 1],
    [4, U.collector, 1],
  ];
  // Bộ lớn: sự kiện của các nghệ sĩ sinh thêm + nhà sưu tầm đăng ký (không vượt số chỗ)
  if (BULK) {
    const people = [U.collector, ...BULK.collectors];
    for (const [k, e] of BULK.events.entries()) {
      const idx = events.length;
      const starts = at(e.day, e.hour);
      events.push({
        organizer: e.organizer,
        title: e.title,
        type: e.type,
        description: e.description,
        starts,
        ends: new Date(starts.getTime() + e.hours * 3_600_000),
        location: e.location,
        capacity: e.capacity,
      });
      let seats = 0;
      const want = (k * 5) % 9;
      for (let p = 0; p < want; p++) {
        const guests = p % 4 === 0 ? 2 : 1;
        if (e.capacity !== null && seats + guests > e.capacity) break;
        const user = people[(k + p * 3) % people.length];
        if (
          user === e.organizer ||
          regs.some(([ei, u]) => ei === idx && u === user)
        )
          continue;
        regs.push([idx, user, guests]);
        seats += guests;
      }
    }
  }
  const socialDs = await new DataSource({ type: 'postgres', url }).initialize();
  const q = socialDs.createQueryRunner();
  await q.startTransaction();
  try {
    await q.query(
      `DELETE FROM events WHERE id::text LIKE '00000000-0000-4000-a800-%'`,
    );
    for (const [i, e] of events.entries()) {
      const seats = regs
        .filter(([ei]) => ei === i)
        .reduce((n, [, , g]) => n + g, 0);
      await q.query(
        `INSERT INTO events (id, organizer_id, title, description, type, status, visibility, starts_at, ends_at,
                             timezone, location, cover_image_url, capacity, registered_count, published_at, created_at)
         VALUES ($1, $2, $3, $4, $5, 'published', 'public', $6, $7, 'Asia/Ho_Chi_Minh', $8::jsonb, $9, $10, $11,
                 now() - interval '14 days', now() - interval '14 days')`,
        [
          seedUuid('a', i + 1, 800),
          e.organizer,
          e.title,
          e.description,
          e.type,
          e.starts,
          e.ends,
          JSON.stringify(e.location),
          cover(i),
          e.capacity,
          seats,
        ],
      );
    }
    for (const [i, [ei, user, guests]] of regs.entries()) {
      await q.query(
        `INSERT INTO event_registrations (id, event_id, user_id, guest_count, source, status, created_at)
         VALUES ($1, $2, $3, $4, 'online', 'registered', now() - interval '3 days')`,
        [seedUuid('a', i + 1, 810), seedUuid('a', ei + 1, 800), user, guests],
      );
    }
    await q.commitTransaction();
    console.log(
      `  ${events.length} sự kiện mẫu, ${regs.length} lượt đăng ký (talk online đã kín chỗ)`,
    );
  } catch (e) {
    await q.rollbackTransaction();
    console.log(
      `  ⚠ Không tạo được sự kiện mẫu (đã chạy "npm run migrate" chưa?): ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await q.release();
    await socialDs.destroy();
  }
}

async function main(): Promise<void> {
  const identityDs = await new DataSource({
    type: 'postgres',
    url: requireEnv('IDENTITY_DATABASE_URL'),
  }).initialize();
  const catalogDs = await new DataSource({
    type: 'postgres',
    url: requireEnv('CATALOG_DATABASE_URL'),
  }).initialize();
  // QueryRunner = một kết nối cố định, để BEGIN/COMMIT áp dụng đúng chỗ
  const identity = identityDs.createQueryRunner();
  const catalog = catalogDs.createQueryRunner();
  try {
    console.log('▶ identity: tài khoản + hồ sơ nghệ sĩ');
    await seedIdentity(identity);
    console.log('▶ catalog: thư mục, tác phẩm, ảnh, tag');
    const r = await seedCatalog(catalog);
    console.log('▶ social: đồng bộ user_summaries + artwork_summaries');
    await syncSocial(identityDs, catalogDs);
    console.log('▶ social: bình luận mẫu');
    await seedComments(catalogDs);
    console.log('▶ social: theo dõi mẫu');
    await seedFollows();
    console.log('▶ social: lượt tym mẫu');
    await seedReactions(catalogDs);
    console.log('▶ social: thông báo mẫu');
    await seedNotifications();
    console.log('▶ social: sự kiện mẫu');
    await seedEvents(catalogDs);
    console.log('▶ commerce: đồng bộ tác phẩm + nghệ sĩ cho giỏ hàng');
    await syncCommerce(identityDs, catalogDs);
    console.log('▶ crm: đồng bộ danh bạ khách + dữ liệu mẫu');
    await syncCrm(identityDs, catalogDs);

    console.log(`\n✔ Xong. Mật khẩu mọi tài khoản: ${SEED_PASSWORD}\n`);
    console.table(
      USERS.slice(0, 6).map((u) => ({
        email: u.email,
        vai_tro: u.role,
        ghi_chu: u.onboarded
          ? (SELLERS.find((s) => s.userId === u.id)?.slug ?? '')
          : 'chưa onboarding (hiện popup)',
      })),
    );
    if (BULK) {
      console.log(
        `+ ${BULK.users.length} tài khoản sinh thêm (${BULK.artists.length} nghệ sĩ / gallery, ` +
          `${BULK.collectors.length} nhà sưu tầm), cùng mật khẩu. VD: ${BULK.users[0].email}, ` +
          `${BULK.users[BULK.artists.length].email}`,
      );
    }
    console.log(
      `Tác phẩm: ${ARTWORKS.length} (công khai ${r.published}, nháp ${r.drafts})`,
    );
    if (!r.withImages) {
      console.log(
        '⚠ Chưa cấu hình CLOUDINARY_* trong be/.env nên tác phẩm không có ảnh và chỉ ở dạng nháp.\n' +
          '  Điền khóa Cloudinary rồi chạy lại "npm run seed" để có ảnh và tác phẩm công khai.',
      );
    }
  } finally {
    await identity.release();
    await catalog.release();
    await identityDs.destroy();
    await catalogDs.destroy();
  }
}

main().catch((e: unknown) => {
  console.error('✖ Seed lỗi:', e instanceof Error ? e.message : e);
  process.exit(1);
});
