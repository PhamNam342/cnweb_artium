/**
 * Đồng bộ crm_db thẳng từ các DB khác (dữ liệu có từ trước khi crm chạy, hoặc event bị lỡ):
 * - user_summaries (email, tên, slug nghệ sĩ) từ identity_db
 * - artwork_summaries từ catalog_db
 * - danh bạ khách của từng nghệ sĩ:
 *     · đơn hàng + hóa đơn đã thanh toán (commerce_db) => số đơn, tổng chi, lần mua gần nhất (TÍNH LẠI từ đầu)
 *     · người đăng ký sự kiện + người nhắn tin cho nghệ sĩ (social_db) => thêm nếu chưa có
 * Chạy lại bao nhiêu lần cũng được. Lúc chạy bình thường, consumer của crm tự cập nhật qua RabbitMQ.
 *   npm run sync:crm        (seed cũng tự gọi hàm này)
 */
import { config } from 'dotenv';
import { join } from 'node:path';
import { DataSource } from 'typeorm';

/** Giống CloudinaryService.imageUrl(..., 'medium') — URL ảnh bìa trong event catalog. */
const MEDIUM_TRANSFORM = 'c_limit,w_1200,f_auto,q_auto';

interface Queryable {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export interface CrmSyncResult {
  users: number;
  artworks: number;
  buyers: number;
  /** Khách mới thêm từ sự kiện / tin nhắn. */
  engaged: number;
  contacts: number;
}

interface Purchase {
  seller_id: string;
  user_id: string | null;
  email: string;
  full_name: string | null;
  orders: number;
  spent: string;
  last_at: Date;
}

export async function syncCrmProjections(
  identity: Queryable,
  catalog: Queryable,
  commerce: Queryable | null,
  social: Queryable | null,
  crm: Queryable,
  cloudName = process.env.CLOUDINARY_CLOUD_NAME ?? '',
): Promise<CrmSyncResult> {
  const users = (await identity.query(
    `SELECT u.id AS user_id, lower(u.email) AS email, u.full_name, sp.slug AS seller_slug, u.updated_at
       FROM users u
       LEFT JOIN seller_profiles sp ON sp.user_id = u.id
      WHERE u.deleted_at IS NULL`,
  )) as {
    user_id: string;
    email: string;
    full_name: string;
    seller_slug: string | null;
  }[];
  const userById = new Map(users.map((u) => [u.user_id, u]));

  const artworks = (
    (await catalog.query(
      `SELECT a.id AS artwork_id, a.seller_id, a.title, a.price,
              CASE WHEN a.deleted_at IS NOT NULL THEN 'deleted' ELSE a.status::text END AS status,
              i.public_id, i.version, a.updated_at
         FROM artworks a
         LEFT JOIN LATERAL (
           SELECT public_id, version FROM artwork_images
            WHERE artwork_id = a.id ORDER BY position LIMIT 1
         ) i ON true`,
    )) as {
      artwork_id: string;
      seller_id: string;
      title: string;
      price: string | null;
      status: string;
      public_id: string | null;
      version: number | null;
      updated_at: Date;
    }[]
  ).map((a) => ({
    artwork_id: a.artwork_id,
    seller_id: a.seller_id,
    title: a.title,
    price: a.price,
    status: a.status,
    is_public: ['published', 'sold_out'].includes(a.status),
    cover_image_url:
      a.public_id && cloudName
        ? `https://res.cloudinary.com/${cloudName}/image/upload/${MEDIUM_TRANSFORM}/v${a.version}/${a.public_id}`
        : null,
    updated_at: a.updated_at,
  }));

  // Đơn hàng (theo từng nghệ sĩ trong đơn) + hóa đơn đã thanh toán
  const purchases: Purchase[] = [];
  if (commerce) {
    const orders = (await commerce.query(
      `SELECT so.seller_id, o.buyer_id, COUNT(DISTINCT o.id)::int AS orders,
              SUM(oi.line_total)::text AS spent, MAX(o.paid_at) AS last_at
         FROM orders o
         JOIN seller_orders so ON so.order_id = o.id
         JOIN order_items oi ON oi.seller_order_id = so.id
        WHERE o.paid_at IS NOT NULL
        GROUP BY so.seller_id, o.buyer_id`,
    )) as {
      seller_id: string;
      buyer_id: string;
      orders: number;
      spent: string;
      last_at: Date;
    }[];
    for (const o of orders) {
      const u = userById.get(o.buyer_id);
      if (!u || o.buyer_id === o.seller_id) continue;
      purchases.push({
        seller_id: o.seller_id,
        user_id: o.buyer_id,
        email: u.email,
        full_name: u.full_name,
        orders: o.orders,
        spent: o.spent,
        last_at: o.last_at,
      });
    }
    const invoices = (await commerce.query(
      `SELECT seller_id, buyer_id, lower(customer_email) AS email, max(customer_name) AS full_name,
              COUNT(*)::int AS orders, SUM(total_amount)::text AS spent, MAX(paid_at) AS last_at
         FROM invoices
        WHERE status = 'paid' AND paid_at IS NOT NULL
        GROUP BY seller_id, buyer_id, lower(customer_email)`,
    )) as (Omit<Purchase, 'user_id'> & { buyer_id: string | null })[];
    for (const i of invoices) {
      const u = i.buyer_id ? userById.get(i.buyer_id) : undefined;
      if (i.buyer_id && i.buyer_id === i.seller_id) continue;
      purchases.push({
        ...i,
        user_id: u && u.email === i.email ? u.user_id : null,
      });
    }
  }

  // Người đăng ký sự kiện + người mở hội thoại với nghệ sĩ
  const engaged: {
    seller_id: string;
    user_id: string;
    source: 'event' | 'inquiry';
    at: Date;
  }[] = [];
  if (social) {
    const regs = (await social.query(
      `SELECT e.organizer_id AS seller_id, r.user_id, MIN(r.created_at) AS at
         FROM event_registrations r JOIN events e ON e.id = r.event_id
        WHERE r.user_id IS NOT NULL AND r.status <> 'cancelled'
        GROUP BY e.organizer_id, r.user_id`,
    )) as { seller_id: string; user_id: string; at: Date }[];
    engaged.push(...regs.map((r) => ({ ...r, source: 'event' as const })));
    const chats = (await social.query(
      `SELECT a.user_id AS user_id, b.user_id AS other_id, MIN(c.created_at) AS at
         FROM conversations c
         JOIN conversation_participants a ON a.conversation_id = c.id
         JOIN conversation_participants b ON b.conversation_id = c.id AND b.user_id <> a.user_id
        WHERE c.type = 'direct' AND c.created_by = a.user_id
        GROUP BY a.user_id, b.user_id`,
    )) as { user_id: string; other_id: string; at: Date }[];
    for (const c of chats) {
      // Chỉ tính khi người được nhắn là nghệ sĩ (giống social.inquiry.started)
      if (userById.get(c.other_id)?.seller_slug) {
        engaged.push({
          seller_id: c.other_id,
          user_id: c.user_id,
          source: 'inquiry',
          at: c.at,
        });
      }
    }
  }

  await crm.query('BEGIN');
  try {
    await crm.query(
      `INSERT INTO user_summaries (user_id, email, full_name, seller_slug, updated_at)
       SELECT user_id, email, full_name, seller_slug, updated_at
         FROM json_to_recordset($1::json)
           AS x(user_id uuid, email varchar, full_name varchar, seller_slug varchar, updated_at timestamptz)
       ON CONFLICT (user_id) DO UPDATE SET
         email = EXCLUDED.email, full_name = EXCLUDED.full_name,
         seller_slug = EXCLUDED.seller_slug, updated_at = EXCLUDED.updated_at`,
      [JSON.stringify(users)],
    );
    await crm.query(
      `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, price, status, is_public, updated_at)
       SELECT artwork_id, seller_id, title, cover_image_url, price, status, is_public, updated_at
         FROM json_to_recordset($1::json)
           AS x(artwork_id uuid, seller_id uuid, title varchar, cover_image_url varchar, price bigint,
                status varchar, is_public boolean, updated_at timestamptz)
       ON CONFLICT (artwork_id) DO UPDATE SET
         seller_id = EXCLUDED.seller_id, title = EXCLUDED.title,
         cover_image_url = EXCLUDED.cover_image_url, price = EXCLUDED.price,
         status = EXCLUDED.status, is_public = EXCLUDED.is_public, updated_at = EXCLUDED.updated_at`,
      [JSON.stringify(artworks)],
    );
    // Tác phẩm đã bị xóa hẳn khỏi catalog: giữ dòng (private view đang dùng), đánh dấu đã xóa
    await crm.query(
      `UPDATE artwork_summaries SET status = 'deleted', is_public = false
        WHERE NOT (artwork_id = ANY($1::uuid[])) AND status <> 'deleted'`,
      [artworks.map((a) => a.artwork_id)],
    );

    // Gộp đơn + hóa đơn của cùng một khách (theo nghệ sĩ + email)
    const merged = new Map<string, Purchase>();
    for (const p of purchases) {
      const key = `${p.seller_id}|${p.email}`;
      const cur = merged.get(key);
      if (!cur) merged.set(key, { ...p });
      else {
        cur.orders += p.orders;
        cur.spent = (BigInt(cur.spent) + BigInt(p.spent)).toString();
        cur.last_at = new Date(
          Math.max(+new Date(cur.last_at), +new Date(p.last_at)),
        );
        cur.user_id ??= p.user_id;
        cur.full_name ??= p.full_name;
      }
    }
    for (const p of merged.values()) {
      const params = [
        p.seller_id,
        p.user_id,
        p.email,
        p.full_name,
        p.orders,
        p.spent,
        p.last_at,
      ];
      const updated = p.user_id
        ? ((await crm.query(
            `UPDATE contacts SET full_name = COALESCE(full_name, $3), total_orders = $4,
               total_spent = $5, last_order_at = $6, updated_at = now()
             WHERE seller_id = $1 AND user_id = $2 RETURNING id`,
            [p.seller_id, p.user_id, p.full_name, p.orders, p.spent, p.last_at],
          )) as [unknown[], number] | unknown[])
        : [];
      const n = Array.isArray(updated[0]) ? updated[0].length : updated.length;
      if (n > 0) continue;
      await crm.query(
        `INSERT INTO contacts (seller_id, user_id, email, full_name, source, total_orders, total_spent, last_order_at)
         VALUES ($1, $2, $3, $4, 'purchase', $5, $6, $7)
         ON CONFLICT (seller_id, email) DO UPDATE SET
           user_id = COALESCE(contacts.user_id, EXCLUDED.user_id),
           full_name = COALESCE(contacts.full_name, EXCLUDED.full_name),
           total_orders = EXCLUDED.total_orders, total_spent = EXCLUDED.total_spent,
           last_order_at = EXCLUDED.last_order_at, updated_at = now()`,
        params,
      );
    }

    let added = 0;
    for (const e of engaged) {
      const u = userById.get(e.user_id);
      if (!u || e.user_id === e.seller_id) continue;
      const r = (await crm.query(
        `INSERT INTO contacts (seller_id, user_id, email, full_name, source, created_at)
         SELECT $1::uuid, $2::uuid, $3::varchar, $4::varchar, $5::contact_source, $6::timestamptz
          WHERE NOT EXISTS (SELECT 1 FROM contacts WHERE seller_id = $1 AND user_id = $2)
         ON CONFLICT (seller_id, email) DO NOTHING
         RETURNING id`,
        [e.seller_id, e.user_id, u.email, u.full_name, e.source, e.at],
      )) as unknown[];
      added += r.length;
    }

    const [{ n }] = (await crm.query(
      `SELECT COUNT(*)::int AS n FROM contacts`,
    )) as { n: number }[];
    await crm.query('COMMIT');
    return {
      users: users.length,
      artworks: artworks.length,
      buyers: merged.size,
      engaged: added,
      contacts: n,
    };
  } catch (e) {
    await crm.query('ROLLBACK');
    throw e;
  }
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Thiếu ${name} trong be/.env`);
  return v;
}

async function optional(name: string): Promise<DataSource | null> {
  const url = process.env[name];
  if (!url) {
    console.log(`  ⚠ Bỏ qua phần cần ${name} (chưa có trong be/.env)`);
    return null;
  }
  return new DataSource({ type: 'postgres', url }).initialize();
}

async function main(): Promise<void> {
  config({ path: join(__dirname, '..', '.env'), quiet: true });
  const [identity, catalog, crm] = await Promise.all(
    ['IDENTITY_DATABASE_URL', 'CATALOG_DATABASE_URL', 'CRM_DATABASE_URL'].map(
      (k) =>
        new DataSource({ type: 'postgres', url: requireEnv(k) }).initialize(),
    ),
  );
  const commerce = await optional('COMMERCE_DATABASE_URL');
  const social = await optional('SOCIAL_DATABASE_URL');
  // QueryRunner = một kết nối cố định, để BEGIN/COMMIT áp dụng đúng chỗ
  const qr = crm.createQueryRunner();
  try {
    const r = await syncCrmProjections(identity, catalog, commerce, social, qr);
    console.log(
      `✔ crm: ${r.users} người dùng, ${r.artworks} tác phẩm, ${r.buyers} khách đã mua, ` +
        `+${r.engaged} khách từ sự kiện / tin nhắn — tổng ${r.contacts} khách trong danh bạ`,
    );
  } finally {
    await qr.release();
    await Promise.all(
      [identity, catalog, crm, commerce, social].map((s) => s?.destroy()),
    );
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    console.error('✖ Đồng bộ crm lỗi:', e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
