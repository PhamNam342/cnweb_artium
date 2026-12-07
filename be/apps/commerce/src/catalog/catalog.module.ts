import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatalogProjectionConsumer } from './catalog-projection.consumer';
import { ArtworkSummary, SellerSummary } from './catalog-projection.entities';

@Module({
  imports: [TypeOrmModule.forFeature([ArtworkSummary, SellerSummary])],
  providers: [CatalogProjectionConsumer],
  exports: [TypeOrmModule, CatalogProjectionConsumer],
})
export class CatalogProjectionModule {}
