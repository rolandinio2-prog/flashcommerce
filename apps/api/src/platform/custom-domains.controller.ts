import { Controller, Get, Query } from '@nestjs/common';

import { CustomDomainsService } from './custom-domains.service';

/** Public: the store asks which business a custom host (its own domain) belongs to. */
@Controller('catalog/storefront')
export class StorefrontHostController {
  constructor(private readonly domains: CustomDomainsService) {}

  @Get('host')
  byHost(@Query('host') host?: string) {
    return this.domains.storefrontByHost(host);
  }
}
