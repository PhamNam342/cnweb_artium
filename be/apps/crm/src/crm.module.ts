import {
  CommonAuthModule,
  HealthModule,
  ServiceConfigModule,
} from '@app/common';
import { DatabaseModule, OutboxModule } from '@app/database';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { join } from 'node:path';
import { AudienceController } from './audience/audience.controller';
import { AudienceService } from './audience/audience.service';
import { CampaignWorker } from './campaigns/campaign-worker';
import {
  CampaignRecipient,
  CampaignSegment,
  EmailCampaign,
} from './campaigns/campaign.entity';
import { CampaignsController } from './campaigns/campaigns.controller';
import { CampaignsService } from './campaigns/campaigns.service';
import { TrackingController } from './campaigns/tracking.controller';
import { CrmLinks } from './common/links';
import { crmEnvSchema } from './config/crm-env';
import { Contact } from './contacts/contact.entity';
import { ContactsController } from './contacts/contacts.controller';
import { ContactsService } from './contacts/contacts.service';
import { CrmMailService } from './mail/mail.service';
import {
  PrivateView,
  PrivateViewArtwork,
  PrivateViewInvitee,
} from './private-views/private-view.entity';
import {
  PrivateViewsController,
  PublicPrivateViewController,
} from './private-views/private-views.controller';
import { PrivateViewsService } from './private-views/private-views.service';
import { Segment, SegmentMember } from './segments/segment.entity';
import { SegmentsController } from './segments/segments.controller';
import { SegmentsService } from './segments/segments.service';
import { PortfolioSite } from './sites/portfolio-site.entity';
import {
  MySiteController,
  PublicSiteController,
} from './sites/sites.controller';
import { SitesService } from './sites/sites.service';
import { ArtworkSummary } from './summaries/artwork-summary.entity';
import { UserSummary } from './summaries/user-summary.entity';
import { ContactSyncService } from './sync/contact-sync.service';
import { CrmEventsConsumer } from './sync/crm-events.consumer';

/**
 * Crm service: danh bạ khách (tự đồng bộ từ đơn hàng, hóa đơn, sự kiện, tin nhắn), nhóm khách,
 * email marketing (job gửi + theo dõi mở / click / hủy đăng ký) và phòng xem riêng (private view).
 * Schema: docs/database/schema-entities.md, mục "Crm Service".
 */
@Module({
  imports: [
    ServiceConfigModule.forRoot('crm', 3005, crmEnvSchema),
    DatabaseModule.forRoot({
      migrations: [join(__dirname, 'database/migrations/*.{ts,js}')],
    }),
    TypeOrmModule.forFeature([
      UserSummary,
      ArtworkSummary,
      Contact,
      Segment,
      SegmentMember,
      EmailCampaign,
      CampaignSegment,
      CampaignRecipient,
      PrivateView,
      PrivateViewArtwork,
      PrivateViewInvitee,
      PortfolioSite,
    ]),
    OutboxModule,
    CommonAuthModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    HealthModule,
  ],
  controllers: [
    ContactsController,
    AudienceController,
    SegmentsController,
    CampaignsController,
    TrackingController,
    PrivateViewsController,
    PublicPrivateViewController,
    MySiteController,
    PublicSiteController,
  ],
  providers: [
    CrmLinks,
    CrmMailService,
    ContactsService,
    AudienceService,
    SegmentsService,
    CampaignsService,
    CampaignWorker,
    PrivateViewsService,
    SitesService,
    ContactSyncService,
    CrmEventsConsumer,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class CrmModule {}
