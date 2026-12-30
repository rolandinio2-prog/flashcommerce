import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CatalogService } from './catalog.service';
import { MarketplaceService } from './marketplace.service';

@Controller('catalog')
export class CatalogController {
  constructor(
    private readonly catalogService: CatalogService,
    private readonly marketplace: MarketplaceService,
  ) {}

  /** Etapa 3: every store of FastPay, for the customer app home. */
  @Get('stores')
  getStores() {
    return this.marketplace.stores();
  }

  /** Etapa 3: stores and products across all stores. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('search')
  search(@Query('q') q?: string, @Query('rubro') rubro?: string) {
    return this.marketplace.search(q, rubro);
  }

  /** R4d: which business owns a store subdomain (used by the store when opened at <sub>.fastpay.com.bo). */
  @Get('storefront')
  getStorefront(@Query('subdomain') subdomain?: string) {
    return this.catalogService.getStorefront(subdomain);
  }

  /** Where a store opens, for links that still use the platform's own address. */
  @Get('storefront/address')
  getStoreAddress(@Query('tenant') tenantCode?: string) {
    return this.catalogService.getStoreAddress(tenantCode);
  }

  @Get('branches')
  getBranches(@Query('tenant') tenantCode?: string) {
    return this.catalogService.getBranches(tenantCode);
  }

  @Get()
  getCatalog(
    @Query('tenant') tenantCode?: string,
    @Query('branch') branchCode?: string,
  ) {
    return this.catalogService.getCatalog(tenantCode, branchCode);
  }
}
