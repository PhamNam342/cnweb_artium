import type { AuthUser } from '@app/common';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ContactSource } from '../contacts/contact.entity';
import { SaveSiteDto, SubscribeDto } from './dto/site.dto';
import { PortfolioSite, SiteTemplate } from './portfolio-site.entity';

export const SITE_NOT_FOUND =
  'Trang portfolio không tồn tại hoặc chưa xuất bản';
export const NEWSLETTER_TAG = 'bản tin';

export interface SiteArtwork {
  id: string;
  title: string;
  coverImageUrl: string | null;
  price: number | null;
  status: string;
}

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
  publishedAt: string | null;
  updatedAt: string | null;
}

/** Cấu hình cho nghệ sĩ (kèm slug + số người đăng ký bản tin). */
export interface MySiteView extends SiteSettings {
  slug: string | null;
  subscribers: number;
}

/** Trang công khai /site/:slug. */
export interface PublicSiteView {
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

const DEFAULTS: SiteSettings = {
  isPublished: false,
  template: SiteTemplate.Classic,
  accentColor: '#0f6bff',
  headline: null,
  about: null,
  heroArtworkId: null,
  featuredArtworkIds: [],
  showPrices: true,
  newsletterEnabled: true,
  newsletterTitle: null,
  contactEmail: null,
  publishedAt: null,
  updatedAt: null,
};

/**
 * Trang portfolio riêng của nghệ sĩ (Figma landing "Portfolio": trang chuyên nghiệp, bày tác phẩm đang bán,
 * thu người đăng ký bản tin). Người đăng ký vào thẳng danh bạ (nguồn 'website', nhãn "bản tin")
 * để gửi email marketing.
 */
@Injectable()
export class SitesService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async mine(user: AuthUser): Promise<MySiteView> {
    const site = await this.ds
      .getRepository(PortfolioSite)
      .findOne({ where: { sellerId: user.id } });
    const [u] = await this.ds.query<{ seller_slug: string | null }[]>(
      `SELECT seller_slug FROM user_summaries WHERE user_id = $1`,
      [user.id],
    );
    const [c] = await this.ds.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM contacts
        WHERE seller_id = $1 AND status = 'active' AND $2 = ANY(tags)`,
      [user.id, NEWSLETTER_TAG],
    );
    return {
      ...(site ? this.settings(site) : DEFAULTS),
      slug: u?.seller_slug ?? null,
      subscribers: c.n,
    };
  }

  async save(user: AuthUser, dto: SaveSiteDto): Promise<MySiteView> {
    const featured = [...new Set(dto.featuredArtworkIds)];
    const ids = [
      ...featured,
      ...(dto.heroArtworkId ? [dto.heroArtworkId] : []),
    ];
    if (ids.length) {
      const own = await this.ds.query<{ artwork_id: string }[]>(
        `SELECT artwork_id FROM artwork_summaries
          WHERE seller_id = $1 AND artwork_id = ANY($2::uuid[])`,
        [user.id, ids],
      );
      if (own.length !== new Set(ids).size)
        throw new BadRequestException('Chỉ chọn được tác phẩm của bạn');
    }
    if (dto.isPublished) {
      const [u] = await this.ds.query<{ seller_slug: string | null }[]>(
        `SELECT seller_slug FROM user_summaries WHERE user_id = $1`,
        [user.id],
      );
      if (!u?.seller_slug)
        throw new BadRequestException(
          'Cần có hồ sơ nghệ sĩ (đường dẫn trang) trước khi xuất bản',
        );
    }
    const repo = this.ds.getRepository(PortfolioSite);
    const prev = await repo.findOne({ where: { sellerId: user.id } });
    await repo.save({
      sellerId: user.id,
      isPublished: dto.isPublished,
      template: dto.template,
      accentColor: dto.accentColor,
      headline: dto.headline ?? null,
      about: dto.about ?? null,
      heroArtworkId: dto.heroArtworkId ?? null,
      featuredArtworkIds: featured,
      showPrices: dto.showPrices,
      newsletterEnabled: dto.newsletterEnabled,
      newsletterTitle: dto.newsletterTitle ?? null,
      contactEmail: dto.contactEmail ?? null,
      publishedAt: dto.isPublished
        ? (prev?.publishedAt ?? new Date())
        : (prev?.publishedAt ?? null),
    });
    return this.mine(user);
  }

  async publicSite(slug: string): Promise<PublicSiteView> {
    const { site, seller } = await this.findPublished(slug);
    const ids = [
      ...site.featuredArtworkIds,
      ...(site.heroArtworkId ? [site.heroArtworkId] : []),
    ];
    const rows = ids.length
      ? await this.ds.query<
          {
            artwork_id: string;
            title: string;
            cover_image_url: string | null;
            price: string | null;
            status: string;
          }[]
        >(
          `SELECT artwork_id, title, cover_image_url, price, status FROM artwork_summaries
            WHERE seller_id = $1 AND is_public AND artwork_id = ANY($2::uuid[])`,
          [seller.user_id, ids],
        )
      : [];
    const byId = new Map(
      rows.map((r) => [
        r.artwork_id,
        {
          id: r.artwork_id,
          title: r.title,
          coverImageUrl: r.cover_image_url,
          price: site.showPrices && r.price !== null ? Number(r.price) : null,
          status: r.status,
        } satisfies SiteArtwork,
      ]),
    );
    return {
      slug,
      sellerId: seller.user_id,
      name: seller.full_name,
      template: site.template,
      accentColor: site.accentColor,
      headline: site.headline,
      about: site.about,
      hero: (site.heroArtworkId && byId.get(site.heroArtworkId)) || null,
      featured: site.featuredArtworkIds
        .map((id) => byId.get(id))
        .filter((a): a is SiteArtwork => !!a),
      showPrices: site.showPrices,
      newsletter: {
        enabled: site.newsletterEnabled,
        title: site.newsletterTitle,
      },
      contactEmail: site.contactEmail,
    };
  }

  /**
   * Đăng ký bản tin: thêm vào danh bạ (nguồn 'website') hoặc gắn nhãn cho khách đã có.
   * Người đã hủy nhận thư mà đăng ký lại => nhận thư lại (họ vừa tự đồng ý).
   * Luôn trả cùng một kết quả để không lộ email nào đã có trong danh bạ.
   */
  async subscribe(slug: string, dto: SubscribeDto): Promise<{ ok: true }> {
    const { site, seller } = await this.findPublished(slug);
    if (!site.newsletterEnabled)
      throw new BadRequestException('Nghệ sĩ chưa mở đăng ký bản tin');
    if (dto.website) return { ok: true };
    await this.ds.query(
      `INSERT INTO contacts (seller_id, email, full_name, source, status, tags)
       VALUES ($1, $2, $3, $4, 'active', ARRAY[$5]::text[])
       ON CONFLICT (seller_id, email) DO UPDATE SET
         full_name = COALESCE(contacts.full_name, EXCLUDED.full_name),
         status = CASE WHEN contacts.status = 'unsubscribed' THEN 'active'::contact_status ELSE contacts.status END,
         tags = CASE WHEN $5 = ANY(contacts.tags) THEN contacts.tags ELSE array_append(contacts.tags, $5) END,
         updated_at = now()`,
      [
        seller.user_id,
        dto.email,
        dto.fullName ?? null,
        ContactSource.Website,
        NEWSLETTER_TAG,
      ],
    );
    return { ok: true };
  }

  private async findPublished(slug: string) {
    const [seller] = await this.ds.query<
      { user_id: string; full_name: string }[]
    >(
      `SELECT user_id, full_name FROM user_summaries
        WHERE seller_slug = $1 AND seller_active`,
      [slug],
    );
    const site = seller
      ? await this.ds
          .getRepository(PortfolioSite)
          .findOne({ where: { sellerId: seller.user_id, isPublished: true } })
      : null;
    if (!seller || !site) throw new NotFoundException(SITE_NOT_FOUND);
    return { site, seller };
  }

  private settings(s: PortfolioSite): SiteSettings {
    return {
      isPublished: s.isPublished,
      template: s.template,
      accentColor: s.accentColor,
      headline: s.headline,
      about: s.about,
      heroArtworkId: s.heroArtworkId,
      featuredArtworkIds: s.featuredArtworkIds,
      showPrices: s.showPrices,
      newsletterEnabled: s.newsletterEnabled,
      newsletterTitle: s.newsletterTitle,
      contactEmail: s.contactEmail,
      publishedAt: s.publishedAt?.toISOString() ?? null,
      updatedAt: s.updatedAt?.toISOString() ?? null,
    };
  }
}
