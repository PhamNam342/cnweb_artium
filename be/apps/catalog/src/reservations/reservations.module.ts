import { Module } from '@nestjs/common';
import { ArtworksModule } from '../artworks/artworks.module';
import { OrderEventsConsumer } from './order-events.consumer';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [ArtworksModule],
  providers: [ReservationsService, OrderEventsConsumer],
  exports: [ReservationsService, OrderEventsConsumer],
})
export class ReservationsModule {}
