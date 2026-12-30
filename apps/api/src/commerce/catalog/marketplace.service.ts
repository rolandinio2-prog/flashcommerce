import { BadRequestException, Injectable } from '@nestjs/common';

import { DatabaseService } from '../../core/database/database.service';
import {
  defaultStates,
  parseStates,
  type ServiceStates,
} from '../../core/branch-operations/service-policy';

export const BUSINESS_CATEGORIES = [
  'COMIDA',
  'MERCADO',
  'FARMACIA',
  'ROPA',
  'TECNOLOGIA',
  'ELECTRODOMESTICOS',
  'HOGAR',
  'BELLEZA',
  'OTROS',
] as const;
export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

type StoreRow = {
  tenant_code: string;
  tenant_name: string;
  store_subdomain: string | null;
  business_category: BusinessCategory;
  logo_image_id: string | null;
  cover_image_id: string | null;
  brand_color: string | null;
  branch_code: string;
  branch_name: string;
  delivery_enabled: boolean;
  cash_on_delivery_enabled: boolean;
  states: ServiceStates | null;
  live_now: boolean;
  prep_minutes: number | null;
  fee_from: string | null;
  minimum_order: string | null;
  eta_min: number | null;
  eta_max: number | null;
};

const logoUrl = (id: string | null) =>
  id ? `/api/v1/catalog/images/${id}` : null;

/** Escapes LIKE wildcards so a search for "50%" matches the text itself. */
const likeTerm = (value: string) =>
  '%' + value.replace(/[\\%_]/g, (c) => '\\' + c) + '%';

/**
 * Etapa 3: the customer app as a marketplace. The directory lists every active business with a
 * branch that is taking orders and has something to sell; the search finds stores and products
 * across all of them. Public, read-only, no customer data.
 */
@Injectable()
export class MarketplaceService {
  constructor(private readonly db: DatabaseService) {}

  async stores() {
    const r = await this.db.query<StoreRow>(
      `select t.code as tenant_code, t.name as tenant_name, t.store_subdomain, t.business_category,
              tb.logo_image_id::text as logo_image_id, tb.cover_image_id::text as cover_image_id, tb.brand_color,
              b.code as branch_code, b.name as branch_name, b.delivery_enabled,
              (b.cash_on_delivery_enabled and public.tenant_platform_delivery_v1(t.id)) as cash_on_delivery_enabled,
              s.states,
              exists (select 1 from public.live_sessions l
                       where l.tenant_id = t.id and l.branch_id = b.id and l.status = 'LIVE'
                         and exists (select 1 from public.tenant_products p
                                      where p.tenant_id = t.id and p.product = 'LIVE' and p.status = 'ACTIVE')) as live_now,
              b.delivery_default_prep_minutes as prep_minutes,
              z.fee_from::text as fee_from, z.minimum_order::text as minimum_order, z.eta_min, z.eta_max
         from public.tenants t
         join public.branches b on b.tenant_id = t.id and b.status = 'ACTIVE'
         left join public.tenant_branding tb on tb.tenant_id = t.id
         left join lateral (
           select min(dz.delivery_fee) as fee_from, min(dz.minimum_order) as minimum_order,
                  min(dz.eta_min_minutes) as eta_min, max(dz.eta_max_minutes) as eta_max
             from public.delivery_zones dz
            where dz.tenant_id = t.id and dz.branch_id = b.id and dz.status = 'ACTIVE'
         ) z on true
         left join public.branch_service_settings s on s.tenant_id = t.id and s.branch_id = b.id
        where t.status = 'ACTIVE' and t.payments_status = 'VERIFIED'
          and exists (select 1 from public.branch_products bp
                        join public.products p on p.tenant_id = bp.tenant_id and p.id = bp.product_id and p.active
                       where bp.tenant_id = t.id and bp.branch_id = b.id and bp.is_available)
        order by t.name, b.name
        limit 500`,
    );
    const byTenant = new Map<
      string,
      {
        code: string;
        name: string;
        category: BusinessCategory;
        logoUrl: string | null;
        /** M1: the store's published cover and brand color (null = FastPay defaults). */
        coverUrl: string | null;
        brandColor: string | null;
        subdomain: string | null;
        liveNow: boolean;
        branches: {
          code: string;
          name: string;
          open: boolean;
          delivery: boolean;
          takeaway: boolean;
          cashOnDelivery: boolean;
          liveNow: boolean;
          /** Delivery: time window, cheapest fee and smallest minimum among its zones (null = unknown). */
          deliveryEta: { min: number; max: number } | null;
          deliveryFeeFrom: number | null;
          minimumOrder: number | null;
          pickupMinutes: number | null;
        }[];
      }
    >();
    for (const row of r.rows) {
      const states = row.states ? parseStates(row.states) : defaultStates();
      const open = states.ORDERING === 'ENABLED';
      const delivery =
        open && states.DELIVERY === 'ENABLED' && row.delivery_enabled;
      const store = byTenant.get(row.tenant_code) ?? {
        code: row.tenant_code,
        name: row.tenant_name,
        category: row.business_category,
        logoUrl: logoUrl(row.logo_image_id),
        coverUrl: logoUrl(row.cover_image_id),
        brandColor: row.brand_color,
        subdomain: row.store_subdomain,
        liveNow: false,
        branches: [],
      };
      store.liveNow = store.liveNow || row.live_now;
      store.branches.push({
        code: row.branch_code,
        name: row.branch_name,
        open,
        delivery,
        takeaway:
          open &&
          (states.TAKEAWAY === 'ENABLED' || states.PICKUP === 'ENABLED'),
        cashOnDelivery: delivery && row.cash_on_delivery_enabled,
        liveNow: row.live_now,
        deliveryEta:
          delivery && row.eta_min != null && row.eta_max != null
            ? { min: row.eta_min, max: row.eta_max }
            : null,
        deliveryFeeFrom:
          delivery && row.fee_from != null ? Number(row.fee_from) : null,
        minimumOrder:
          delivery && row.minimum_order != null
            ? Number(row.minimum_order)
            : null,
        pickupMinutes: row.prep_minutes ?? null,
      });
      byTenant.set(row.tenant_code, store);
    }
    const stores = [...byTenant.values()].sort(
      (a, b) =>
        Number(b.liveNow) - Number(a.liveNow) ||
        Number(b.branches.some((x) => x.open)) -
          Number(a.branches.some((x) => x.open)) ||
        a.name.localeCompare(b.name, 'es'),
    );
    return { categories: BUSINESS_CATEGORIES, stores };
  }

  /**
   * Stores and products across all stores. M2: with a rubro (business category) the term is
   * optional and the results are that rubro's stores and products.
   */
  async search(queryInput: string | undefined, categoryInput?: string) {
    const q = (queryInput ?? '').trim().replace(/\s+/g, ' ');
    const category = categoryInput?.trim().toUpperCase() || null;
    if (
      category &&
      !(BUSINESS_CATEGORIES as readonly string[]).includes(category)
    )
      throw new BadRequestException('Rubro no válido.');
    if (q.length > 60 || (q.length < 2 && !(category && q.length === 0)))
      throw new BadRequestException('Escribe entre 2 y 60 caracteres.');
    const term = q ? likeTerm(q) : '%';
    const [stores, products] = await Promise.all([
      this.db.query<{
        tenant_code: string;
        tenant_name: string;
        logo_image_id: string | null;
        branch_code: string;
      }>(
        `select distinct on (t.code) t.code as tenant_code, t.name as tenant_name,
                tb.logo_image_id::text as logo_image_id, b.code as branch_code
           from public.tenants t
           join public.branches b on b.tenant_id = t.id and b.status = 'ACTIVE'
           left join public.tenant_branding tb on tb.tenant_id = t.id
          where t.status = 'ACTIVE' and t.payments_status = 'VERIFIED' and t.name ilike $1
            and ($2::text is null or t.business_category = $2)
          order by t.code, b.name
          limit 10`,
        [term, category],
      ),
      this.db.query<{
        tenant_code: string;
        tenant_name: string;
        branch_code: string;
        branch_name: string;
        product_id: string;
        name: string;
        image_url: string | null;
        price: string;
        price_from: boolean;
        currency: string;
        category_name: string;
      }>(
        `select t.code as tenant_code, t.name as tenant_name, b.code as branch_code, b.name as branch_name,
                p.id::text as product_id, p.name, p.image_url, coalesce(v.low, bp.price)::text as price,
                coalesce(v.low < v.high, false) as price_from, bp.currency,
                c.name as category_name
           from public.products p
           join public.tenants t on t.id = p.tenant_id and t.status = 'ACTIVE' and t.payments_status = 'VERIFIED'
           join public.product_categories c on c.tenant_id = p.tenant_id and c.id = p.category_id and c.active
           join public.branch_products bp on bp.tenant_id = p.tenant_id and bp.product_id = p.id and bp.is_available
           join public.branches b on b.tenant_id = bp.tenant_id and b.id = bp.branch_id and b.status = 'ACTIVE'
           -- T6: the cheapest size or presentation on sale, and whether others cost more («Desde Bs 180»).
           left join lateral (
             select min(cbp.price) as low, max(cbp.price) as high
               from public.products child
               join public.branch_products cbp on cbp.tenant_id = child.tenant_id and cbp.product_id = child.id
                    and cbp.branch_id = bp.branch_id and cbp.is_available
              where child.tenant_id = p.tenant_id and child.presentation_parent_id = p.id and child.active
           ) v on true
          where p.active
            and p.presentation_parent_id is null and p.garnish_parent_id is null
            and (p.name ilike $1 or c.name ilike $1)
            and ($2::text is null or t.business_category = $2)
          order by (p.name ilike $1) desc, t.name, p.name
          limit 60`,
        [term, category],
      ),
    ]);
    return {
      query: q,
      category,
      stores: stores.rows.map((s) => ({
        code: s.tenant_code,
        name: s.tenant_name,
        logoUrl: logoUrl(s.logo_image_id),
        branchCode: s.branch_code,
      })),
      products: products.rows.map((p) => ({
        tenantCode: p.tenant_code,
        tenantName: p.tenant_name,
        branchCode: p.branch_code,
        branchName: p.branch_name,
        productId: p.product_id,
        name: p.name,
        imageUrl: p.image_url,
        price: Number(p.price),
        priceFrom: p.price_from,
        currency: p.currency,
        /** M2: the store's own product category, shown as the «subrubro» filter. */
        categoryName: p.category_name,
      })),
    };
  }
}
