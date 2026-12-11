import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum SiteTemplate {
  Classic = 'classic',
  Gallery = 'gallery',
  Dark = 'dark',
}

/**
 * Trang portfolio riêng của nghệ sĩ (/site/:slug): giới thiệu, tác phẩm nổi bật, đăng ký nhận bản tin.
 * Ảnh, tên, giá tác phẩm lấy từ artwork_summaries (projection catalog) — chỉ hiện tác phẩm công khai.
 */
@Entity('portfolio_sites')
@Check('chk_portfolio_sites_accent', `"accent_color" ~ '^#[0-9a-f]{6}$'`)
@Check(
  'chk_portfolio_sites_featured',
  `cardinality("featured_artwork_ids") <= 12`,
)
export class PortfolioSite {
  @PrimaryColumn({
    name: 'seller_id',
    type: 'uuid',
    primaryKeyConstraintName: 'PK_portfolio_sites',
  })
  sellerId!: string;

  @Column({ name: 'is_published', type: 'boolean', default: false })
  isPublished!: boolean;

  @Column({
    type: 'enum',
    enum: SiteTemplate,
    enumName: 'site_template',
    default: SiteTemplate.Classic,
  })
  template!: SiteTemplate;

  @Column({
    name: 'accent_color',
    type: 'varchar',
    length: 7,
    default: '#0f6bff',
  })
  accentColor!: string;

  @Column({ type: 'varchar', length: 160, nullable: true })
  headline!: string | null;

  @Column({ type: 'text', nullable: true })
  about!: string | null;

  @Column({ name: 'hero_artwork_id', type: 'uuid', nullable: true })
  heroArtworkId!: string | null;

  @Column({
    name: 'featured_artwork_ids',
    type: 'uuid',
    array: true,
    default: () => "'{}'",
  })
  featuredArtworkIds!: string[];

  @Column({ name: 'show_prices', type: 'boolean', default: true })
  showPrices!: boolean;

  @Column({ name: 'newsletter_enabled', type: 'boolean', default: true })
  newsletterEnabled!: boolean;

  @Column({
    name: 'newsletter_title',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  newsletterTitle!: string | null;

  @Column({
    name: 'contact_email',
    type: 'varchar',
    length: 320,
    nullable: true,
  })
  contactEmail!: string | null;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
