import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import {
  assertCanStopOffering,
  effectiveOffered,
  parseOffered,
} from '../core/branch-operations/service-policy';
import { DatabaseService } from '../core/database/database.service';
import { StaffService } from '../core/staff/staff.service';
import {
  addDays,
  GRACE_DAYS,
  subscriptionState,
  todayIn,
} from './billing-rules';
import { subdomainProblem } from './store-domains';
import { BUSINESS_CATEGORIES } from '../commerce/catalog/marketplace.service';
import type { PlatformPrincipal } from './platform-auth.service';

const PRODUCTS = ['COMMERCE', 'DELIVERY', 'LIVE'] as const;
type Product = (typeof PRODUCTS)[number];
const STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z0-9][A-Z0-9_-]{1,29}$/;

export interface AdminPersonInput {
  firstName?: unknown;
  lastName?: unknown;
  identityDocument?: unknown;
  phone?: unknown;
  email?: unknown;
}
export interface CreateTenantInput {
  code?: unknown;
  name?: unknown;
  branchCode?: unknown;
  branchName?: unknown;
  timezone?: unknown;
  products?: unknown;
  /** The store address; required with COMMERCE. */
  subdomain?: unknown;
  admin?: AdminPersonInput;
}

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : undefined;

const SUBDOMAIN_IN_USE = 'Ese subdominio ya lo usa o lo usó otro negocio.';
const SUBDOMAIN_REQUIRED =
  'Toda tienda necesita un subdominio. Escribe uno para continuar.';

/** Two requests at once pass the check together: the unique index stops the second, which hears the same reason. */
function takenAs(message: string) {
  return (error: unknown): never => {
    const e = error as { code?: string; constraint?: string } | null;
    if (e?.code === '23505')
      throw new ConflictException(
        e.constraint === 'uq_tenants_store_subdomain'
          ? SUBDOMAIN_IN_USE
          : message,
      );
    throw error;
  };
}

/** Businesses (tenants) as seen by the FlashCommerce Cloud platform console. */
@Injectable()
export class PlatformTenantsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly staff: StaffService,
  ) {}

  private code(value: unknown, field: string) {
    const c = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!CODE.test(c))
      throw new BadRequestException(
        `${field}: 2 a 30 letras, números, guion o guion bajo.`,
      );
    return c;
  }
  private name(value: unknown, field: string) {
    const n = str(value);
    if (!n || n.length > 150)
      throw new BadRequestException(`${field} es obligatorio (máx. 150).`);
    return n;
  }
  private products(value: unknown): Product[] {
    if (!Array.isArray(value) || !value.length)
      throw new BadRequestException('Elige al menos un producto.');
    const set = [...new Set(value)];
    if (!set.every((p) => (PRODUCTS as readonly unknown[]).includes(p)))
      throw new BadRequestException('Producto no válido.');
    return set as Product[];
  }
  private id(value: string) {
    if (!UUID.test(value)) throw new BadRequestException('id no es válido.');
    return value;
  }
  private audit(
    client: { query: (text: string, values?: unknown[]) => Promise<unknown> },
    actor: PlatformPrincipal,
    action: string,
    tenantId: string | null,
    details: object,
  ) {
    return client.query(
      'insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,$2,$3::uuid,$4::jsonb)',
      [actor.userId, action, tenantId, JSON.stringify(details)],
    );
  }

  async list() {
    const r = await this.db.query<{
      id: string;
      code: string;
      name: string;
      status: string;
      created_at: string;
      branches: number;
      products: string[] | null;
      staff: number;
      paid_until: string | null;
      store_subdomain: string | null;
      business_category: string;
      monthly_amount: string;
      has_admin: boolean;
      commission_due: string;
    }>(
      `select t.id::text, t.code, t.name, t.status, t.created_at::text,
              (select count(*)::int from public.branches b where b.tenant_id=t.id) as branches,
              (select array_agg(p.product order by p.product) from public.tenant_products p where p.tenant_id=t.id and p.status='ACTIVE') as products,
              (select count(*)::int from public.staff_users u where u.tenant_id=t.id) as staff,
              (select s.paid_until::text from public.tenant_subscriptions s where s.tenant_id=t.id) as paid_until,
              t.store_subdomain,
              t.business_category,
              coalesce(
                (select s.monthly_price_override from public.tenant_subscriptions s where s.tenant_id=t.id),
                (select coalesce(sum(pp.monthly_price), 0) from public.tenant_products p
                   join public.platform_product_prices pp on pp.product=p.product
                  where p.tenant_id=t.id and p.status='ACTIVE'))::text as monthly_amount,
              exists (select 1 from public.staff_user_branches ub join public.staff_users u on u.id=ub.user_id
                       where ub.tenant_id=t.id and ub.role='ADMIN' and u.status='ACTIVE') as has_admin,
              (select coalesce(sum(c.total_commission), 0) from public.tenant_commission_statements c
                where c.tenant_id=t.id and c.status='DUE')::text as commission_due
         from public.tenants t order by t.created_at desc`,
    );
    const today = todayIn();
    return {
      tenants: r.rows.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        status: t.status,
        createdAt: t.created_at,
        branchCount: t.branches,
        products: t.products ?? [],
        staffCount: t.staff,
        paidUntil: t.paid_until,
        storeSubdomain: t.store_subdomain,
        businessCategory: t.business_category,
        monthlyAmount: Number(t.monthly_amount),
        hasAdmin: t.has_admin,
        commissionDue: Number(t.commission_due),
        subscription: t.paid_until
          ? {
              ...subscriptionState(t.paid_until, today),
              suspendsOn: addDays(t.paid_until, GRACE_DAYS + 1),
            }
          : null,
      })),
    };
  }

  async get(idInput: string) {
    const id = this.id(idInput);
    const t = await this.db.query<{
      id: string;
      code: string;
      name: string;
      status: string;
      created_at: string;
      store_subdomain: string | null;
      business_category: string;
      offered_services: string[] | null;
    }>(
      'select id::text, code, name, status, created_at::text, store_subdomain, business_category, offered_services from public.tenants where id=$1::uuid',
      [id],
    );
    if (!t.rowCount) throw new NotFoundException('Negocio no encontrado.');
    const [branches, products, audit] = await Promise.all([
      this.db.query<{
        id: string;
        code: string;
        name: string;
        status: string;
        timezone: string;
        staff: number;
      }>(
        `select b.id::text, b.code, b.name, b.status, b.timezone,
                (select count(*)::int from public.staff_user_branches ub where ub.tenant_id=b.tenant_id and ub.branch_id=b.id) as staff
           from public.branches b where b.tenant_id=$1::uuid order by b.created_at`,
        [id],
      ),
      this.db.query<{ product: string; status: string }>(
        'select product, status from public.tenant_products where tenant_id=$1::uuid',
        [id],
      ),
      this.db.query<{
        action: string;
        details: unknown;
        created_at: string;
        actor: string | null;
      }>(
        `select e.action, e.details, e.created_at::text, u.display_name as actor
           from public.platform_audit_events e left join public.platform_users u on u.id=e.actor_user_id
          where e.tenant_id=$1::uuid order by e.created_at desc limit 50`,
        [id],
      ),
    ]);
    const row = t.rows[0];
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      status: row.status,
      createdAt: row.created_at,
      storeSubdomain: row.store_subdomain,
      businessCategory: row.business_category,
      // P5: what the business offers its customers (null in the database = the usual for its category).
      services: effectiveOffered(row.business_category, row.offered_services),
      products: Object.fromEntries(
        PRODUCTS.map((p) => [
          p,
          products.rows.find((x) => x.product === p)?.status === 'ACTIVE',
        ]),
      ),
      branches: branches.rows.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        status: b.status,
        timezone: b.timezone,
        staffCount: b.staff,
      })),
      audit: audit.rows.map((e) => ({
        action: e.action,
        details: e.details,
        at: e.created_at,
        actor: e.actor,
      })),
    };
  }

  /**
   * Creates the business, its first branch and the contracted products in one transaction, then
   * its first ADMIN. If the admin step fails the business stays and the admin can be created later.
   */
  async create(actor: PlatformPrincipal, input: CreateTenantInput) {
    const code = this.code(input?.code, 'Código del negocio');
    const name = this.name(input?.name, 'Nombre del negocio');
    const branchCode = this.code(
      input?.branchCode ?? 'CENTRAL',
      'Código de la sucursal',
    );
    const branchName = this.name(
      input?.branchName ?? 'Sucursal Central',
      'Nombre de la sucursal',
    );
    const timezone = str(input?.timezone) ?? 'America/La_Paz';
    if (!/^[A-Za-z_]+\/[A-Za-z_]+(\/[A-Za-z_]+)?$/.test(timezone))
      throw new BadRequestException('Zona horaria no válida.');
    const products = this.products(input?.products);
    const subdomain = this.subdomain(input?.subdomain);
    if (!subdomain && products.includes('COMMERCE'))
      throw new BadRequestException(SUBDOMAIN_REQUIRED);
    // Validate the admin before writing anything, so a typo does not leave a business without admin.
    if (!str(input?.admin?.firstName) || !str(input?.admin?.lastName))
      throw new BadRequestException(
        'Nombre y apellido del administrador son obligatorios.',
      );

    const taken = 'Ya existe un negocio con ese código.';
    const create = this.db.withTransaction(async (client) => {
      const exists = await client.query(
        'select 1 from public.tenants where upper(code)=$1 or slug=$2',
        [code, code.toLowerCase()],
      );
      if (exists.rowCount) throw new ConflictException(taken);
      if (subdomain) await this.subdomainFree(client, subdomain, null);
      const t = await client.query<{ id: string }>(
        'insert into public.tenants (code, name, slug, store_subdomain) values ($1,$2,$3,$4) returning id::text',
        [code, name, code.toLowerCase(), subdomain],
      );
      const id = t.rows[0].id;
      await client.query(
        'insert into public.branches (tenant_id, code, name, slug, timezone) values ($1::uuid,$2,$3,$4,$5)',
        [id, branchCode, branchName, branchCode.toLowerCase(), timezone],
      );
      for (const p of PRODUCTS)
        await client.query(
          'insert into public.tenant_products (tenant_id, product, status) values ($1::uuid,$2,$3)',
          [id, p, products.includes(p) ? 'ACTIVE' : 'INACTIVE'],
        );
      await this.audit(client, actor, 'TENANT_CREATED', id, {
        code,
        name,
        branchCode,
        products,
        subdomain,
      });
      return id;
    });
    const tenantId = await create.catch(takenAs(taken));
    // The business is already created: an admin failure is reported, not thrown,
    // so the console can say so and offer to add the admin from the detail.
    let admin: Awaited<
      ReturnType<PlatformTenantsService['createInitialAdmin']>
    > | null = null;
    let adminError: string | null = null;
    try {
      admin = await this.createInitialAdmin(actor, tenantId, input.admin ?? {});
    } catch (e) {
      const body: unknown =
        e instanceof HttpException ? e.getResponse() : undefined;
      const msg =
        typeof body === 'object' && body !== null && 'message' in body
          ? body.message
          : undefined;
      adminError =
        typeof msg === 'string' ? msg : 'No se pudo crear el administrador.';
    }
    return { ...(await this.get(tenantId)), initialAdmin: admin, adminError };
  }

  /** First ADMIN of the business's first branch; the temporary password is shown once. */
  async createInitialAdmin(
    actor: PlatformPrincipal,
    tenantIdInput: string,
    person: AdminPersonInput,
  ) {
    const tenantId = this.id(tenantIdInput);
    const r = await this.db.query<{ tenant_code: string; branch_code: string }>(
      `select t.code as tenant_code, b.code as branch_code from public.tenants t
         join public.branches b on b.tenant_id=t.id where t.id=$1::uuid order by b.created_at limit 1`,
      [tenantId],
    );
    if (!r.rowCount) throw new NotFoundException('Negocio sin sucursal.');
    const created = await this.staff.createInitialAdminForPlatform({
      tenantCode: r.rows[0].tenant_code,
      branchCode: r.rows[0].branch_code,
      firstName: str(person.firstName),
      lastName: str(person.lastName),
      identityDocument: str(person.identityDocument),
      phone: str(person.phone),
      email: str(person.email),
    });
    await this.audit(this.db, actor, 'INITIAL_ADMIN_CREATED', tenantId, {
      userCode: created.credentials.userCode,
    });
    return {
      tenantCode: r.rows[0].tenant_code,
      branchCode: r.rows[0].branch_code,
      userCode: created.credentials.userCode,
      temporaryPassword: created.credentials.temporaryPassword,
      displayName: created.user.displayName,
    };
  }

  async setStatus(
    actor: PlatformPrincipal,
    idInput: string,
    input: { status?: unknown; reason?: unknown },
  ) {
    const id = this.id(idInput);
    const status = input?.status;
    if (!(STATUSES as readonly unknown[]).includes(status))
      throw new BadRequestException('Estado no válido.');
    const reason = str(input?.reason)?.slice(0, 300) ?? null;
    if (status !== 'ACTIVE' && !reason)
      throw new BadRequestException('Indica el motivo.');
    await this.db.withTransaction(async (client) => {
      const r = await client.query<{ status: string; last: string | null }>(
        `select t.status, (select e.action from public.platform_audit_events e
                            where e.tenant_id=t.id and e.action in ('TENANT_STATUS_CHANGED','TENANT_AUTO_SUSPENDED')
                            order by e.created_at desc limit 1) as last
           from public.tenants t where t.id=$1::uuid for update of t`,
        [id],
      );
      if (!r.rowCount) throw new NotFoundException('Negocio no encontrado.');
      // Suspending what billing already closed is a new decision: from then on a payment does not lift it.
      if (
        r.rows[0].status === status &&
        (status !== 'SUSPENDED' || r.rows[0].last !== 'TENANT_AUTO_SUSPENDED')
      )
        return;
      await client.query(
        'update public.tenants set status=$2, updated_at=now() where id=$1::uuid',
        [id, status],
      );
      if (status !== 'ACTIVE')
        await client.query(
          'update public.staff_sessions set revoked_at=now() where tenant_id=$1::uuid and revoked_at is null',
          [id],
        );
      await this.audit(client, actor, 'TENANT_STATUS_CHANGED', id, {
        from: r.rows[0].status,
        to: status,
        reason,
      });
    });
    return this.get(id);
  }

  /** Whether the business has a store (a delivery company does not). */
  private async sells(client: PoolClient, tenantId: string) {
    const r = await client.query(
      "select 1 from public.tenant_products where tenant_id=$1::uuid and product='COMMERCE' and status='ACTIVE'",
      [tenantId],
    );
    return !!r.rowCount;
  }

  /** A valid subdomain, or null when it comes empty. */
  private subdomain(raw: unknown): string | null {
    if (raw === undefined || raw === null || raw === '') return null;
    if (typeof raw !== 'string')
      throw new BadRequestException('Indica el subdominio.');
    const subdomain = raw.trim().toLowerCase();
    const problem = subdomainProblem(subdomain);
    if (problem) throw new BadRequestException(problem);
    return subdomain;
  }

  /** Not used by another business, nor kept for one that used it before (its printed QR codes). */
  private async subdomainFree(
    client: PoolClient,
    subdomain: string,
    tenantId: string | null,
  ) {
    const taken = await client.query(
      `select 1 from public.tenants where store_subdomain=$1 and id is distinct from $2::uuid
       union all
       select 1 from public.store_retired_subdomains where subdomain=$1 and tenant_id is distinct from $2::uuid`,
      [subdomain, tenantId],
    );
    if (taken.rowCount) throw new ConflictException(SUBDOMAIN_IN_USE);
  }

  /**
   * R4d: the business store address <subdomain>.fastpay.com.bo. A store always has one; the previous one
   * stays reserved for it and redirects. Only a business without a store may leave it empty.
   */
  async setSubdomain(
    actor: PlatformPrincipal,
    idInput: string,
    input: { subdomain?: unknown },
  ) {
    const id = this.id(idInput);
    const subdomain = this.subdomain(input?.subdomain);
    const save = this.db.withTransaction(async (client) => {
      const r = await client.query<{ store_subdomain: string | null }>(
        'select store_subdomain from public.tenants where id=$1::uuid for update',
        [id],
      );
      if (!r.rowCount) throw new NotFoundException('Negocio no encontrado.');
      if (r.rows[0].store_subdomain === subdomain) return;
      if (subdomain) await this.subdomainFree(client, subdomain, id);
      else if (await this.sells(client, id))
        throw new BadRequestException(SUBDOMAIN_REQUIRED);
      await client.query(
        'update public.tenants set store_subdomain=$2, updated_at=now() where id=$1::uuid',
        [id, subdomain],
      );
      await this.audit(client, actor, 'STORE_SUBDOMAIN_CHANGED', id, {
        from: r.rows[0].store_subdomain,
        to: subdomain,
      });
    });
    await save.catch(takenAs(SUBDOMAIN_IN_USE));
    return this.get(id);
  }

  /** Etapa 3: the business category (rubro) shown in the customer app store directory. */
  async setCategory(
    actor: PlatformPrincipal,
    idInput: string,
    input: { category?: unknown },
  ) {
    const id = this.id(idInput);
    const category = input?.category;
    if (
      typeof category !== 'string' ||
      !(BUSINESS_CATEGORIES as readonly string[]).includes(category)
    )
      throw new BadRequestException('Elige un rubro de la lista.');
    await this.db.withTransaction(async (client) => {
      const r = await client.query<{
        business_category: string;
        offered_services: string[] | null;
      }>(
        'select business_category, offered_services from public.tenants where id=$1::uuid for update',
        [id],
      );
      if (!r.rowCount) throw new NotFoundException('Negocio no encontrado.');
      const { business_category: current, offered_services: stored } =
        r.rows[0];
      if (current === category) return;
      await assertCanStopOffering(
        client,
        id,
        effectiveOffered(current, stored),
        effectiveOffered(category, stored),
      );
      await client.query(
        'update public.tenants set business_category=$2, updated_at=now() where id=$1::uuid',
        [id, category],
      );
      await this.audit(client, actor, 'BUSINESS_CATEGORY_CHANGED', id, {
        from: current,
        to: category,
      });
    });
    return this.get(id);
  }

  /** P5: the services the business offers (Retiro, Delivery, Envío a otras ciudades, Comer en el local, Reservas). */
  async setServices(
    actor: PlatformPrincipal,
    idInput: string,
    input: { services?: unknown },
  ) {
    const id = this.id(idInput);
    await this.db.withTransaction(async (client) => {
      const r = await client.query<{
        business_category: string;
        offered_services: string[] | null;
      }>(
        'select business_category, offered_services from public.tenants where id=$1::uuid for update',
        [id],
      );
      if (!r.rowCount) throw new NotFoundException('Negocio no encontrado.');
      const { business_category: category, offered_services: stored } =
        r.rows[0];
      const services = parseOffered(input?.services, category);
      const before = effectiveOffered(category, stored);
      if (
        stored &&
        before.length === services.length &&
        before.every((s) => services.includes(s))
      )
        return;
      await assertCanStopOffering(client, id, before, services);
      await client.query(
        'update public.tenants set offered_services=$2::text[], updated_at=now() where id=$1::uuid',
        [id, services],
      );
      await this.audit(client, actor, 'BUSINESS_SERVICES_CHANGED', id, {
        from: before,
        to: services,
      });
    });
    return this.get(id);
  }

  async setProducts(
    actor: PlatformPrincipal,
    idInput: string,
    input: { products?: unknown },
  ) {
    const id = this.id(idInput);
    const products = this.products(input?.products);
    await this.db.withTransaction(async (client) => {
      const r = await client.query<{ store_subdomain: string | null }>(
        'select store_subdomain from public.tenants where id=$1::uuid for update',
        [id],
      );
      if (!r.rowCount) throw new NotFoundException('Negocio no encontrado.');
      if (products.includes('COMMERCE') && !r.rows[0].store_subdomain)
        throw new BadRequestException(
          'Asigna primero el subdominio de la tienda.',
        );
      for (const p of PRODUCTS)
        await client.query(
          `insert into public.tenant_products (tenant_id, product, status) values ($1::uuid,$2,$3)
           on conflict (tenant_id, product) do update set status=excluded.status, updated_at=now()`,
          [id, p, products.includes(p) ? 'ACTIVE' : 'INACTIVE'],
        );
      await this.audit(client, actor, 'TENANT_PRODUCTS_CHANGED', id, {
        products,
      });
    });
    return this.get(id);
  }
}
