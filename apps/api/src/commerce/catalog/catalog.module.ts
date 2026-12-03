import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { MarketplaceService } from './marketplace.service';

@Module({
  controllers: [CatalogController],
  providers: [CatalogService, MarketplaceService],
})
export class CatalogModule {}
