import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  STORE_ADDRESS_COLUMNS,
  storeOrigin,
  type StoreAddress,
} from '../../platform/store-domains';
import type { StaffSessionPrincipal } from './staff.types';

export function commercialLinks(
  base: string | undefined,
  tenant: string,
  branch: string,
  businessCategory: string | null,
  address: StoreAddress,
) {
  if (![tenant, branch].every((code) => /^[A-Za-z0-9_-]{1,80}$/.test(code)))
    throw new ServiceUnavailableException('Commercial links unavailable');
  let url: URL;
  try {
    url = new URL(base?.trim() || '');
  } catch {
    throw new ServiceUnavailableException(
      'Public customer URL is not configured',
    );
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '[::1]'
  ) {
    throw new ServiceUnavailableException(
      'Public customer URL must be an HTTPS origin',
    );
  }
  // Restaurants open a menu; every other business opens its store (/menu redirects there too).
  const prefix =
    !businessCategory || businessCategory === 'COMIDA' ? 'menu' : 'tienda';
  const path = `/${prefix}/${encodeURIComponent(tenant)}`;
  const own = storeOrigin(base, address);
  const origin = own ?? url.origin;
  return {
    // With its path, the link opens the installed app; the app never opens a business's own domain.
    commerceUrl: address.store_custom_host && own ? own : `${origin}${path}`,
    branchUrl: `${origin}${path}/${encodeURIComponent(branch)}`,
  };
}
@Injectable()
export class StaffCommercialLinksService {
  constructor(private readonly databaseService: DatabaseService) {}
  async getLinks(principal: StaffSessionPrincipal) {
    if (
      !['ADMIN', 'MANAGER'].includes(principal.role) ||
      principal.passwordChangeRequired
    )
      throw new ForbiddenException('Commercial links access denied');
    const result = await this.databaseService.query<
      StoreAddress & {
        tenant_code: string;
        tenant_name: string;
        branch_code: string;
        branch_name: string;
        business_category: string | null;
      }
    >(
      `
      select t.code as tenant_code, t.name as tenant_name, t.business_category, b.code as branch_code, b.name as branch_name,
        ${STORE_ADDRESS_COLUMNS}
      from public.tenants t inner join public.branches b on b.tenant_id = t.id
      where t.id = $1::uuid and b.id = $2::uuid
        and t.status = 'ACTIVE' and b.status = 'ACTIVE'
      limit 1
    `,
      [principal.tenantId, principal.branchId],
    );
    const row = result.rows[0];
    if (
      !row ||
      row.tenant_code !== principal.tenantCode ||
      row.branch_code !== principal.branchCode
    )
      throw new ForbiddenException('Commerce or branch unavailable');
    return {
      tenant: { code: row.tenant_code, name: row.tenant_name },
      branch: { code: row.branch_code, name: row.branch_name },
      ...commercialLinks(
        process.env.FLASH_CUSTOMER_URL,
        row.tenant_code,
        row.branch_code,
        row.business_category,
        row,
      ),
    };
  }
}
