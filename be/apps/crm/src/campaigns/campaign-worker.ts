import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CampaignsService } from './campaigns.service';

/** Job gửi chiến dịch: mỗi 10 giây chạy một lượt (tắt bằng CAMPAIGN_WORKER_ENABLED=false). */
@Injectable()
export class CampaignWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CampaignWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly batch: number;

  constructor(
    private readonly campaigns: CampaignsService,
    private readonly config: ConfigService,
  ) {
    this.batch = Number(config.get('CAMPAIGN_BATCH_SIZE', 50));
  }

  onApplicationBootstrap(): void {
    if (this.config.get('CAMPAIGN_WORKER_ENABLED', 'true') !== 'true') return;
    this.timer = setInterval(() => void this.run(), 10_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Một lượt; bỏ qua nếu lượt trước chưa xong. */
  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const r = await this.campaigns.tick(this.batch);
      if (r.started || r.sent || r.failed) {
        this.logger.log(
          `Chiến dịch: bắt đầu ${r.started}, gửi ${r.sent}, lỗi ${r.failed}`,
        );
      }
    } catch (e) {
      this.logger.error(`Lượt gửi chiến dịch lỗi: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
