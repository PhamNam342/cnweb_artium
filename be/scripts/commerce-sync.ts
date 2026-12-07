/**
 * Đồng bộ projection của commerce_db (artwork_summaries, seller_summaries) thẳng từ catalog_db và identity_db.
 * Cần khi tác phẩm / hồ sơ nghệ sĩ có TRƯỚC khi commerce chạy (dữ liệu seed, dữ liệu cũ), hoặc event bị lỡ.
 * Chạy lại bao nhiêu lần cũng được. Bình thường consumer của commerce tự cập nhật qua RabbitMQ.
 *   npm run sync:commerce        (seed cũng tự gọi hàm này)
 */
import { config } from 'dotenv';
import { join } from 'node:path';
import { DataSource } from 'typeorm';

/** Giống CloudinaryService.imageUrl(..., 'medium') — URL ảnh bìa trong event catalog. */
const MEDIUM_TRANSFORM = 'c_limit,w_1200,f_auto,q_auto';

interface Queryable {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export interface CommerceSyncResult {
  sellers: number;
  artworks: number;
  purchasable: number;
}

export async function syncCommerceProjections(
  identity: Queryable,
  catalog: Queryable,
  commerce: Queryable,
  cloudName = process.env.CLOUDINARY_CLOUD_NAME ?? '',
): Promise<CommerceSyncResult> {
  const sellers = (await identity.query(
    `SELECT sp.user_id AS seller_id, sp.display_name, sp.slug,
            COALESCE(sp.avatar_url, u.avatar_url) AS avatar_url, sp.updated_at
       FROM seller_profiles sp JOIN users u ON u.id = sp.user_id`,
  )) as unknown[];

  const rows = (await catalog.query(
    `SELECT a.id AS artwork_id, a.seller_id, a.title, a.listing_type,
            CASE WHEN a.deleted_at IS NOT NULL THEN 'archived' ELSE a.status::text END AS status,
            a.price, a.quantity_available, a.updated_at, i.public_id, i.version
       FROM artworks a
       LEFT JOIN LATERAL (
         SELECT public_id, version FROM artwork_images
          WHERE artwork_id = a.id ORDER BY position LIMIT 1
       ) i ON true`,
  )) as {
    artwork_id: string;
    seller_id: string;
    title: string;
    listing_type: string;
    status: string;
    price: string | null;
    quantity_available: number;
    updated_at: Date;
    public_id: string | null;
    version: number | null;
  }[];
  const artworks = rows.map((a) => ({
    artwork_id: a.artwork_id,
    seller_id: a.seller_id,
    title: a.title,
    cover_image_url:
      a.public_id && cloudName
        ? `https://res.cloudinary.com/${cloudName}/image/upload/${MEDIUM_TRANSFORM}/v${a.version}/${a.public_id}`
        : null,
    listing_type: a.listing_type,
    status: a.status,
    price: a.price === null ? null : Number(a.price),
    quantity_available: a.quantity_available,
    updated_at: a.updated_at,
  }));

  await commerce.query('BEGIN');
  try {
    await commerce.query(
      `INSERT INTO seller_summaries (seller_id, display_name, slug, avatar_url, updated_at)
       SELECT seller_id, display_name, slug, avatar_url, updated_at
         FROM json_to_recordset($1::json)
           AS x(seller_id uuid, display_name varchar, slug varchar, avatar_url varchar, updated_at timestamptz)
       ON CONFLICT (seller_id) DO UPDATE SET
         display_name = EXCLUDED.display_name, slug = EXCLUDED.slug,
         avatar_url = EXCLUDED.avatar_url, updated_at = EXCLUDED.updated_at`,
      [JSON.stringify(sellers)],
    );
    await commerce.query(
      `INSERT INTO artwork_summaries
         (artwork_id, seller_id, title, cover_image_url, listing_type, status, price, quantity_available, updated_at)
       SELECT artwork_id, seller_id, title, cover_image_url, listing_type, status, price, quantity_available, updated_at
         FROM json_to_recordset($1::json)
           AS x(artwork_id uuid, seller_id uuid, title varchar, cover_image_url varchar, listing_type varchar,
                status varchar, price bigint, quantity_available int, updated_at timestamptz)
       ON CONFLICT (artwork_id) DO UPDATE SET
         seller_id = EXCLUDED.seller_id, title = EXCLUDED.title, cover_image_url = EXCLUDED.cover_image_url,
         listing_type = EXCLUDED.listing_type, status = EXCLUDED.status, price = EXCLUDED.price,
         quantity_available = EXCLUDED.quantity_available, updated_at = EXCLUDED.updated_at`,
      [JSON.stringify(artworks)],
    );
    // Tác phẩm đã bị xóa hẳn khỏi catalog (VD: seed xóa rồi tạo lại) => không còn mua được
    await commerce.query(
      `UPDATE artwork_summaries SET status = 'archived'
        WHERE status <> 'archived' AND NOT (artwork_id = ANY($1::uuid[]))`,
      [artworks.map((a) => a.artwork_id)],
    );
    await commerce.query('COMMIT');
  } catch (e) {
    await commerce.query('ROLLBACK');
    throw e;
  }
  return {
    sellers: sellers.length,
    artworks: artworks.length,
    purchasable: artworks.filter(
      (a) =>
        a.status === 'published' &&
        a.listing_type === 'for_sale' &&
        a.quantity_available > 0,
    ).length,
  };
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Thiếu ${name} trong be/.env`);
  return v;
}

async function main(): Promise<void> {
  config({ path: join(__dirname, '..', '.env'), quiet: true });
  const sources = await Promise.all(
    [
      'IDENTITY_DATABASE_URL',
      'CATALOG_DATABASE_URL',
      'COMMERCE_DATABASE_URL',
    ].map((k) =>
      new DataSource({ type: 'postgres', url: requireEnv(k) }).initialize(),
    ),
  );
  const commerce = sources[2].createQueryRunner();
  try {
    const r = await syncCommerceProjections(sources[0], sources[1], commerce);
    console.log(
      `✔ commerce: ${r.sellers} nghệ sĩ, ${r.artworks} tác phẩm (${r.purchasable} đang mở bán)`,
    );
  } finally {
    await commerce.release();
    await Promise.all(sources.map((s) => s.destroy()));
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    console.error(
      '✖ Đồng bộ commerce lỗi:',
      e instanceof Error ? e.message : e,
    );
    process.exit(1);
  });
}
