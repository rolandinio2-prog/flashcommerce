import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isPromotionCategory } from '../cart/sauce-pricing';
import {
  STORE_ADDRESS_COLUMNS,
  type StoreAddress,
} from '../../platform/store-domains';
import {
  collectionView,
  showcaseView,
} from '../../core/branch-operations/store-models';
import { DatabaseService } from '../../core/database/database.service';
import {
  type VideoProviderName,
  playback,
  videoProvider,
} from '../../videos/video-provider';

interface CatalogRow {
  has_garnishes: boolean;
  garnish_parent_id: string | null;
  garnish_label: string | null;
  garnish_image_url: string | null;
  garnish_sort_order: number;
  category_id: string;
  category_name: string;
  category_slug: string;
  category_requires_rice: boolean;
  sort_order: number;
  has_presentations: boolean;
  presentation_parent_id: string | null;
  presentation_label: string | null;
  presentation_sort_order: number;
  variant_color: string | null;
  variant_color_hex: string | null;
  variant_size: string | null;
  product_id: string;
  sku: string | null;
  product_name: string;
  description: string | null;
  image_url: string | null;
  video: {
    id: string;
    provider: VideoProviderName;
    uid: string | null;
    duration: number | string | null;
  } | null;
  price: string;
  currency: string;
  is_available: boolean;
  available_quantity: number | null;
  preparation_minutes: number;
}

@Injectable()
export class CatalogService {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireCode(value: string | undefined): string {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(value)) {
      throw new BadRequestException(
        'A valid commerce and branch identifier is required',
      );
    }
    return value;
  }

  async getBranches(tenantCode: string | undefined) {
    const tenant = this.requireCode(tenantCode);
    const result = await this.databaseService.query<{
      tenant_code: string;
      tenant_name: string;
      branch_code: string;
      branch_name: string;
    }>(
      `
      select t.code as tenant_code, t.name as tenant_name,
             b.code as branch_code, b.name as branch_name
      from public.tenants t
      inner join public.branches b on b.tenant_id = t.id
      where t.code = $1 and t.status = 'ACTIVE' and b.status = 'ACTIVE'
      order by b.name, b.code
    `,
      [tenant],
    );
    if (!result.rows.length)
      throw new NotFoundException('Commerce unavailable');
    return {
      tenant: {
        code: result.rows[0].tenant_code,
        name: result.rows[0].tenant_name,
      },
      branches: result.rows.map((row) => ({
        code: row.branch_code,
        name: row.branch_name,
      })),
    };
  }

  async getCatalog(
    tenantCode: string | undefined,
    branchCode: string | undefined,
  ) {
    tenantCode = this.requireCode(tenantCode);
    branchCode = this.requireCode(branchCode);
    const branchResult = await this.databaseService.query<{
      tenant_id: string;
      tenant_code: string;
      tenant_name: string;
      business_category: string;
      branch_code: string;
      branch_name: string;
      timezone: string;
      logo_image_id: string | null;
      store_layout: string | null;
      design: {
        brandColor: string | null;
        coverImageId: string | null;
        welcomeMessage: string | null;
        visibleHours: string | null;
        whatsapp: string | null;
        instagram: string | null;
        facebook: string | null;
        promoText: string | null;
        promoEndsAt: string | null;
        coverTitle: string | null;
        houseDishes: { productId: string; fireImageId: string | null }[] | null;
        storyTitle: string | null;
        storyText: string | null;
        storyImageId: string | null;
        picksTitle: string | null;
        picks: string[] | null;
        entriesTitle: string | null;
        entries:
          | {
              categoryId: string;
              imageId: string | null;
              phrase: string | null;
            }[]
          | null;
        pieceTitle: string | null;
        pieceText: string | null;
        pieceImageId: string | null;
        noticeText: string | null;
        noticeLink: string | null;
        noticeCategoryId: string | null;
        showcaseTitle: string | null;
        phrases: string[] | null;
        videosTitle: string | null;
      } | null;
    }>(
      `
        select
          t.id::text as tenant_id,
          t.code as tenant_code,
          t.name as tenant_name,
          t.business_category,
          (select tb.logo_image_id::text from public.tenant_branding tb where tb.tenant_id = t.id) as logo_image_id,
          (select tb.store_layout from public.tenant_branding tb where tb.tenant_id = t.id) as store_layout,
          (select json_build_object('brandColor', tb.brand_color, 'coverImageId', tb.cover_image_id::text,
             'welcomeMessage', tb.welcome_message, 'visibleHours', tb.visible_hours, 'whatsapp', tb.whatsapp,
             'instagram', tb.instagram, 'facebook', tb.facebook,
             'coverTitle', tb.cover_title, 'houseDishes', tb.house_dishes, 'storyTitle', tb.story_title,
             'storyText', tb.story_text, 'storyImageId', tb.story_image_id::text,
             'picksTitle', tb.picks_title, 'picks', tb.picks, 'entriesTitle', tb.entries_title, 'entries', tb.entries,
             'pieceTitle', tb.piece_title, 'pieceText', tb.piece_text, 'pieceImageId', tb.piece_image_id::text,
             'noticeText', tb.notice_text, 'noticeLink', tb.notice_link, 'noticeCategoryId', tb.notice_category_id::text,
             'showcaseTitle', tb.showcase_title, 'phrases', tb.phrases, 'videosTitle', tb.videos_title,
             'promoText', case when tb.promo_ends_at > now() then tb.promo_text end,
             'promoEndsAt', case when tb.promo_ends_at > now() then tb.promo_ends_at end)
           from public.tenant_branding tb where tb.tenant_id = t.id) as design,
          b.code as branch_code,
          b.name as branch_name,
          b.timezone
        from public.tenants t
        inner join public.branches b
          on b.tenant_id = t.id
        where t.code = $1
          and b.code = $2
          and t.status = 'ACTIVE'
          and b.status = 'ACTIVE'
        limit 1
      `,
      [tenantCode, branchCode],
    );

    const branch = branchResult.rows[0];

    if (!branch) {
      throw new NotFoundException(
        `Tenant or branch not found: ${tenantCode}/${branchCode}`,
      );
    }

    const productsResult = await this.databaseService.query<CatalogRow>(
      `
        select
          c.id::text as category_id,
          c.name as category_name,
          c.slug as category_slug,
          c.requires_rice as category_requires_rice,
          c.sort_order,

          p.id::text as product_id,
          p.sku,
          false as has_garnishes,
          p.garnish_parent_id::text,p.garnish_label,p.garnish_image_url,p.garnish_sort_order,
          exists(select 1 from public.products child join public.branch_products child_bp on child_bp.tenant_id=child.tenant_id and child_bp.product_id=child.id and child_bp.branch_id=bp.branch_id and child_bp.removed_at is null where child.tenant_id=p.tenant_id and child.presentation_parent_id=p.id and child.active) as has_presentations,
          p.presentation_parent_id::text,
          p.presentation_label,
          p.presentation_sort_order,
          p.variant_color,
          p.variant_color_hex,
          p.variant_size,
          p.name as product_name,
          p.description,
          p.image_url,
          -- R5c: the product's first ready, published video (on the root product).
          (
            select json_build_object('id', v.id, 'provider', v.provider, 'uid', v.provider_uid, 'duration', v.duration_seconds)
            from public.product_videos v
            join public.tenants vt on vt.id = v.tenant_id and vt.videos_enabled
            where v.tenant_id = p.tenant_id and v.product_id = coalesce(p.presentation_parent_id, p.id)
              and v.status = 'READY' and v.published
            order by v.sort_order, v.created_at desc
            limit 1
          ) as video,

          bp.price::text as price,
          bp.currency,
          bp.is_available,
          bp.available_quantity,
          bp.preparation_minutes

        from public.branch_products bp

        inner join public.products p
          on p.tenant_id = bp.tenant_id
         and p.id = bp.product_id

        inner join public.product_categories c
          on c.tenant_id = p.tenant_id
         and c.id = p.category_id

        where bp.tenant_id = (
          select id
          from public.tenants
          where code = $1
          limit 1
        )
          and bp.branch_id = (
            select id
            from public.branches
            where tenant_id = bp.tenant_id
              and code = $2
            limit 1
          )
          and bp.removed_at is null
          and p.active = true
          and c.active = true

        order by
          c.sort_order,
          c.name,
          p.name
      `,
      [tenantCode, branchCode],
    );

    const categories = new Map<
      string,
      {
        id: string;
        name: string;
        slug: string;
        sortOrder: number;
        /** Its products are sold with white or chaufa rice. */
        requiresRice: boolean;
        /** The branch's promotion: two sauces included and the rest at a fixed price. */
        saucePromotion: boolean;
        sizeGuide?: {
          measures: string[];
          rows: { size: string; values: (number | null)[] }[];
        };
        products: Array<{
          id: string;
          sku: string | null;
          hasPresentations: boolean;
          hasGarnishes: boolean;
          garnishParentId: string | null;
          garnishLabel: string | null;
          garnishImageUrl: string | null;
          garnishSortOrder: number;

          presentationParentId: string | null;
          presentationLabel: string | null;
          presentationSortOrder: number;
          variantColor: string | null;
          variantColorHex: string | null;
          variantSize: string | null;
          name: string;
          description: string | null;
          imageUrl: string | null;
          photos?: { url: string; color: string | null }[];
          video:
            | (ReturnType<typeof playback> & {
                id: string;
                durationSeconds: number | null;
              })
            | null;
          price: number;
          currency: string;
          available: boolean;
          availableQuantity: number | null;
          preparationMinutes: number;
        }>;
      }
    >();

    for (const row of productsResult.rows) {
      if (!categories.has(row.category_id)) {
        categories.set(row.category_id, {
          id: row.category_id,
          name: row.category_name,
          slug: row.category_slug,
          sortOrder: row.sort_order,
          requiresRice: row.category_requires_rice,
          saucePromotion: isPromotionCategory(
            { tenantCode, branchCode },
            row.category_slug,
          ),
          products: [],
        });
      }

      categories.get(row.category_id)!.products.push({
        id: row.product_id,
        sku: row.sku,
        hasPresentations: row.has_presentations,
        hasGarnishes: row.has_garnishes,
        garnishParentId: row.garnish_parent_id,
        garnishLabel: row.garnish_label,
        garnishImageUrl: row.garnish_image_url,
        garnishSortOrder: row.garnish_sort_order,
        presentationParentId: row.presentation_parent_id,
        presentationLabel: row.presentation_label,
        presentationSortOrder: row.presentation_sort_order,
        variantColor: row.variant_color,
        variantColorHex: row.variant_color_hex,
        variantSize: row.variant_size,
        name: row.product_name,
        description: row.description,
        imageUrl: row.image_url,
        video:
          row.video && videoProvider()
            ? {
                id: row.video.id,
                durationSeconds:
                  row.video.duration == null
                    ? null
                    : Number(row.video.duration),
                ...playback(row.video.provider, row.video.id, row.video.uid),
              }
            : null,
        price: Number(row.price),
        currency: row.currency,
        available: row.is_available,
        availableQuantity: row.available_quantity,
        preparationMinutes: row.preparation_minutes,
      });
    }

    // V2 clothing catalog: garment photos (with their colour) and the size guide of each category.
    const [photos, guides] = await Promise.all([
      this.databaseService.query<{
        product_id: string;
        image_id: string;
        variant_color: string | null;
      }>(
        `select product_id::text, image_id::text, variant_color from public.product_photos where tenant_id=$1::uuid order by product_id, sort_order`,
        [branch.tenant_id],
      ),
      this.databaseService.query<{
        category_id: string;
        measures: string[];
        rows: { size: string; values: (number | null)[] }[];
      }>(
        `select category_id::text, measures, rows from public.category_size_guides where tenant_id=$1::uuid`,
        [branch.tenant_id],
      ),
    ]);
    const photosByProduct = new Map<
      string,
      { url: string; color: string | null }[]
    >();
    for (const p of photos.rows) {
      const list = photosByProduct.get(p.product_id) ?? [];
      list.push({
        url: `/api/v1/catalog/images/${p.image_id}`,
        color: p.variant_color,
      });
      photosByProduct.set(p.product_id, list);
    }
    for (const cat of categories.values()) {
      const g = guides.rows.find((x) => x.category_id === cat.id);
      if (g) cat.sizeGuide = { measures: g.measures, rows: g.rows };
      for (const prod of cat.products) {
        const list = photosByProduct.get(prod.id);
        if (list && !prod.presentationParentId) prod.photos = list;
      }
    }

    return {
      tenant: {
        code: branch.tenant_code,
        name: branch.tenant_name,
        // COMIDA (restaurants) or another kind of business: decides the menu wording.
        businessCategory: branch.business_category,
        logoUrl: branch.logo_image_id
          ? `/api/v1/catalog/images/${branch.logo_image_id}`
          : null,
        // W1: how the store looks on a computer; VITRINA when the business never chose one.
        storeLayout: branch.store_layout ?? 'VITRINA',
        // P3: what the business published in Administración, Tienda (never the draft).
        brandColor: branch.design?.brandColor ?? null,
        coverUrl: branch.design?.coverImageId
          ? `/api/v1/catalog/images/${branch.design.coverImageId}`
          : null,
        welcomeMessage: branch.design?.welcomeMessage ?? null,
        visibleHours: branch.design?.visibleHours ?? null,
        whatsapp: branch.design?.whatsapp ?? null,
        instagram: branch.design?.instagram ?? null,
        facebook: branch.design?.facebook ?? null,
        // Fogón: cover title, the dishes shown first and the story of the business.
        coverTitle: branch.design?.coverTitle ?? null,
        houseDishes: (branch.design?.houseDishes ?? []).map((d) => ({
          productId: d.productId,
          fireImageUrl: d.fireImageId
            ? `/api/v1/catalog/images/${d.fireImageId}`
            : null,
        })),
        story:
          branch.design?.storyTitle || branch.design?.storyText
            ? {
                title: branch.design.storyTitle,
                text: branch.design.storyText,
                imageUrl: branch.design.storyImageId
                  ? `/api/v1/catalog/images/${branch.design.storyImageId}`
                  : null,
              }
            : null,
        // Colección: its words, the products chosen on their card, categories with a photo and the highlighted piece.
        collection:
          branch.store_layout === 'COLECCION'
            ? collectionView(branch.business_category, branch.design)
            : null,
        // Escaparate: the line above the store, the row of products with its tabs, phrases and the title of the videos.
        showcase:
          branch.store_layout === 'ESCAPARATE'
            ? showcaseView(branch.business_category, branch.design)
            : null,
        // T2: the store promotion while it has not ended.
        promotion:
          branch.design?.promoText && branch.design.promoEndsAt
            ? {
                text: branch.design.promoText,
                endsAt: branch.design.promoEndsAt,
              }
            : null,
      },
      branch: {
        code: branch.branch_code,
        name: branch.branch_name,
        timezone: branch.timezone,
      },
      categories: Array.from(categories.values()),
    };
  }

  /** Its subdomain and, while it works, its own domain. */
  async getStoreAddress(tenantCode: string | undefined) {
    const r = await this.databaseService.query<StoreAddress>(
      `select ${STORE_ADDRESS_COLUMNS} from public.tenants t where t.code=$1 and t.status='ACTIVE'`,
      [this.requireCode(tenantCode)],
    );
    if (!r.rowCount) throw new NotFoundException('Tienda no encontrada.');
    return {
      subdomain: r.rows[0].store_subdomain,
      customHost: r.rows[0].store_custom_host,
    };
  }

  async getStorefront(subdomainInput: string | undefined) {
    const subdomain = (subdomainInput ?? '').trim().toLowerCase();
    if (!/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(subdomain))
      throw new NotFoundException('Tienda no encontrada.');
    // An address the store left still finds it: `subdomain` is the current one, where the web redirects.
    const r = await this.databaseService.query<{
      code: string;
      name: string;
      store_subdomain: string | null;
    }>(
      `select code, name, store_subdomain from public.tenants
        where status='ACTIVE' and (store_subdomain=$1
          or id=(select tenant_id from public.store_retired_subdomains where subdomain=$1))`,
      [subdomain],
    );
    if (!r.rowCount) throw new NotFoundException('Tienda no encontrada.');
    return {
      tenantCode: r.rows[0].code,
      tenantName: r.rows[0].name,
      subdomain: r.rows[0].store_subdomain,
    };
  }
}
