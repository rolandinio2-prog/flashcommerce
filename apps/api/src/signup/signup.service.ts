import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';

import { BUSINESS_CATEGORIES } from '../commerce/catalog/marketplace.service';
import { DatabaseService } from '../core/database/database.service';
import { StaffService } from '../core/staff/staff.service';
import { addDays, todayIn } from '../platform/billing-rules';
import {
  DEFAULT_RECEIPT_FOOTER,
  legalNameInput,
  taxIdInput,
} from '../payments/receipt-domain';
import { saveReceiptSettings } from '../payments/sale-receipt.service';
import { subdomainProblem } from '../platform/store-domains';
import { Mailer } from './mailer';

/** A1 «Crear mi tienda» (design/signup/PLAN.md): self-service signup confirmed by email. */

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,}$/;
const LINK_HOURS = 24;
const BRANCH_CODE = 'CENTRAL';
const ALL_PRODUCTS = ['COMMERCE', 'DELIVERY', 'LIVE'];

export interface SignupInput {
  plan?: unknown;
  /** E6: STORE (default) or FLEET, a delivery company. */
  kind?: unknown;
  /** E6: a fleet's base address. */
  baseAddress?: unknown;
  businessName?: unknown;
  /** CV1: stores only, for the header of their sale receipts. */
  legalName?: unknown;
  taxId?: unknown;
  category?: unknown;
  city?: unknown;
  subdomain?: unknown;
  firstName?: unknown;
  lastName?: unknown;
  email?: unknown;
  password?: unknown;
  acceptTerms?: unknown;
}

const text = (v: unknown, max: number, label: string) => {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (!t) throw new BadRequestException(`${label} es obligatorio.`);
  if (t.length > max)
    throw new BadRequestException(`${label}: hasta ${max} letras.`);
  return t;
};
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

/** The business code a signup gets: its store address in capitals, kept within the code rules. */
export function tenantCodeFor(subdomain: string) {
  return subdomain
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 30);
}

/** Local runs and staging e2e get the confirmation link in the response when no mail is configured. */
const exposeLink = () =>
  process.env.FLASH_E2E_NO_THROTTLE === '1' &&
  (process.env.NODE_ENV !== 'production' ||
    process.env.FLASH_DEPLOYMENT === 'staging');

@Injectable()
export class SignupService {
  private readonly logger = new Logger(SignupService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly staff: StaffService,
    private readonly mailer: Mailer,
  ) {}

  async plans() {
    const [plans, settings] = await Promise.all([
      this.db.query<{
        code: string;
        name: string;
        description: string;
        products: string[];
        monthly_price: string;
        kind: string;
        max_drivers: number | null;
      }>(
        'select code, name, description, products, monthly_price::text, kind, max_drivers from public.platform_plans order by sort',
      ),
      this.db.query<{ trial_days: number }>(
        'select trial_days from public.platform_signup_settings',
      ),
    ]);
    return {
      currency: 'BOB',
      trialDays: settings.rows[0]?.trial_days ?? 30,
      plans: plans.rows.map((p) => ({
        code: p.code,
        name: p.name,
        description: p.description,
        products: p.products,
        monthlyPrice: Number(p.monthly_price),
        kind: p.kind,
        maxDrivers: p.max_drivers,
      })),
    };
  }

  /** Whether a store address can be used; a taken one comes with a suggestion. */
  async checkSubdomain(raw: unknown) {
    const subdomain = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    const problem = subdomainProblem(subdomain);
    if (problem) return { subdomain, available: false, problem };
    if (!(await this.subdomainTaken(subdomain)))
      return { subdomain, available: true };
    for (const suffix of ['scz', 'bo', ...[2, 3, 4, 5].map(String)]) {
      const s = `${subdomain}${suffix}`.slice(0, 40);
      if (!subdomainProblem(s) && !(await this.subdomainTaken(s)))
        return {
          subdomain,
          available: false,
          problem: 'Ya está en uso.',
          suggestion: s,
        };
    }
    return { subdomain, available: false, problem: 'Ya está en uso.' };
  }

  private async subdomainTaken(subdomain: string) {
    const code = tenantCodeFor(subdomain);
    const r = await this.db.query(
      `select 1 from public.tenants where store_subdomain=$1 or upper(code)=$2 or slug=$3
       union all
       select 1 from public.store_retired_subdomains where subdomain=$1
       union all
       select 1 from public.seller_signups where subdomain=$1 and status='PENDING' and expires_at>now()
       limit 1`,
      [subdomain, code, code.toLowerCase()],
    );
    return !!r.rowCount;
  }

  /** E6: a free code for a fleet, from its name. */
  private async freeCodeFor(name: string) {
    const base =
      name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 30) || 'flota';
    for (const suffix of ['', 'envios', 'scz', '2', '3', '4', '5', '6']) {
      const s = `${base}${suffix}`.slice(0, 40);
      if (!subdomainProblem(s) && !(await this.subdomainTaken(s))) return s;
    }
    throw new ConflictException(
      'Ya hay una empresa con un nombre parecido. Usa otro nombre.',
    );
  }

  private async emailTaken(email: string) {
    const r = await this.db.query(
      `select 1 from public.staff_users where lower(email)=$1
       union all select 1 from public.seller_signups where email=$1 and status='CONFIRMED' limit 1`,
      [email],
    );
    return !!r.rowCount;
  }

  /** Saves the signup and emails the confirmation link. Nothing is created until it is confirmed. */
  async start(input: SignupInput) {
    const kind = input?.kind === 'FLEET' ? 'FLEET' : 'STORE';
    const fleet = kind === 'FLEET';
    const plan = input?.plan;
    const planRow =
      typeof plan === 'string'
        ? await this.db.query(
            'select 1 from public.platform_plans where code = $1 and kind = $2',
            [plan, kind],
          )
        : null;
    if (typeof plan !== 'string' || !planRow?.rowCount)
      throw new BadRequestException('Elige un plan.');
    const businessName = text(
      input.businessName,
      150,
      fleet ? 'El nombre de la empresa' : 'El nombre del negocio',
    );
    const legalName = fleet ? null : legalNameInput(input.legalName);
    const taxId = fleet ? null : taxIdInput(input.taxId);
    const category = fleet ? 'OTROS' : input.category;
    if (
      typeof category !== 'string' ||
      !(BUSINESS_CATEGORIES as readonly string[]).includes(category)
    )
      throw new BadRequestException('Elige el rubro de tu negocio.');
    const city = text(input.city, 60, 'La ciudad');
    const baseAddress = fleet
      ? text(input.baseAddress, 200, 'La dirección de tu base')
      : null;
    // A fleet has no store address: its code comes from its name.
    const subdomain = fleet
      ? await this.freeCodeFor(businessName)
      : typeof input.subdomain === 'string'
        ? input.subdomain.trim().toLowerCase()
        : '';
    const problem = subdomainProblem(subdomain);
    if (problem) throw new BadRequestException(problem);
    const firstName = text(input.firstName, 80, 'Tu nombre');
    const lastName = text(input.lastName, 80, 'Tu apellido');
    const email =
      typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    if (!EMAIL.test(email) || email.length > 160)
      throw new BadRequestException('Escribe un correo válido.');
    const passwordHash = this.staff.hashSellerPassword(input.password);
    if (input.acceptTerms !== true)
      throw new BadRequestException(
        fleet
          ? 'Para crear tu empresa, acepta los Términos.'
          : 'Para crear tu tienda, acepta los Términos.',
      );
    if (!this.mailer.configured && !exposeLink())
      throw new ServiceUnavailableException(
        'Por ahora no podemos crear tiendas. Vuelve a intentarlo más tarde.',
      );
    if (await this.emailTaken(email))
      throw new ConflictException(
        'Ya hay una cuenta con este correo. Ingresa con él o usa otro.',
      );
    if (await this.subdomainTaken(subdomain))
      throw new ConflictException('Esa dirección ya está en uso. Elige otra.');

    const token = randomBytes(32).toString('base64url');
    await this.db.query(
      `insert into public.seller_signups (email, token_hash, expires_at, plan_code, business_name,
         business_category, city, subdomain, first_name, last_name, password_hash, kind, base_address,
         legal_name, tax_id)
       values ($1,$2, now() + make_interval(hours => $3), $4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        email,
        sha256(token),
        LINK_HOURS,
        plan,
        businessName,
        category,
        city,
        subdomain,
        firstName,
        lastName,
        passwordHash,
        kind,
        baseAddress,
        legalName,
        taxId,
      ],
    );
    const link = `${(process.env.FLASH_CUSTOMER_URL || 'http://localhost:3000').replace(/\/$/, '')}/vender/confirmar?token=${token}`;
    const sent = await this.mailer.send({
      to: email,
      subject: `Confirma tu correo para abrir ${businessName}`,
      text: `Hola, ${firstName}.\n\nPara crear ${fleet ? 'tu empresa de envíos' : 'tu tienda'} ${businessName} en FastPay, abre este enlace:\n${link}\n\nEl enlace vale por ${LINK_HOURS} horas. Si no fuiste tú, ignora este correo.`,
      html: `<p>Hola, ${escapeHtml(firstName)}.</p><p>Para crear ${fleet ? 'tu empresa de envíos' : 'tu tienda'} <strong>${escapeHtml(businessName)}</strong> en FastPay, confirma tu correo:</p><p><a href="${link}">Confirmar mi correo</a></p><p>El enlace vale por ${LINK_HOURS} horas. Si no fuiste tú, ignora este correo.</p>`,
    });
    if (!sent && !exposeLink())
      throw new ServiceUnavailableException(
        'No pudimos enviar el correo. Vuelve a intentarlo en unos minutos.',
      );
    return {
      email,
      expiresInHours: LINK_HOURS,
      ...(exposeLink() ? { devConfirmUrl: link } : {}),
    };
  }

  /**
   * Confirms the email and creates the store: business, first branch, products of the plan, store
   * address, the free trial and the first ADMIN with the seller's password. Confirming twice is safe.
   */
  async confirm(rawToken: unknown) {
    if (typeof rawToken !== 'string' || rawToken.length < 20)
      throw new BadRequestException('El enlace no es válido.');
    const tokenHash = sha256(rawToken);
    const created = await this.db.withTransaction(async (client) => {
      const r = await client.query<{
        id: string;
        status: string;
        expired: boolean;
        tenant_id: string | null;
        plan_code: string;
        business_name: string;
        business_category: string;
        subdomain: string;
        first_name: string;
        last_name: string;
        email: string;
        password_hash: string;
        kind: string;
        base_address: string | null;
        legal_name: string | null;
        tax_id: string | null;
      }>(
        `select id::text, status, expires_at < now() as expired, tenant_id::text, plan_code, business_name,
                business_category, subdomain, first_name, last_name, email, password_hash, kind, base_address,
                legal_name, tax_id
           from public.seller_signups where token_hash=$1 for update`,
        [tokenHash],
      );
      const s = r.rows[0];
      if (!s) throw new NotFoundException('El enlace no es válido.');
      if (s.status === 'CONFIRMED') return { signup: s, fresh: false };
      if (s.expired)
        throw new GoneException(
          'El enlace venció. Vuelve a crear tu tienda para recibir uno nuevo.',
        );
      const code = tenantCodeFor(s.subdomain);
      const taken = await client.query(
        `select 1 from public.tenants where store_subdomain=$1 or upper(code)=$2 or slug=$3
         union all
         select 1 from public.store_retired_subdomains where subdomain=$1`,
        [s.subdomain, code, code.toLowerCase()],
      );
      if (taken.rowCount)
        throw new ConflictException(
          'Esa dirección se ocupó mientras confirmabas. Vuelve a crear tu tienda con otra.',
        );
      const plan = await client.query<{
        products: string[];
        monthly_price: string;
      }>(
        'select products, monthly_price::text from public.platform_plans where code=$1',
        [s.plan_code],
      );
      const trial = await client.query<{ trial_days: number }>(
        'select trial_days from public.platform_signup_settings',
      );
      const t = await client.query<{ id: string }>(
        `insert into public.tenants (code, name, slug, business_category, store_subdomain, payments_status)
         values ($1,$2,$3,$4,$5,'NONE') returning id::text`,
        [
          code,
          s.business_name,
          code.toLowerCase(),
          s.business_category,
          s.kind === 'FLEET' ? null : s.subdomain,
        ],
      );
      const tenantId = t.rows[0].id;
      const branch = await client.query<{ id: string }>(
        `insert into public.branches (tenant_id, code, name, slug, timezone, delivery_origin_address)
         values ($1::uuid,$2,$3,$4,'America/La_Paz',$5) returning id::text`,
        [
          tenantId,
          BRANCH_CODE,
          s.kind === 'FLEET' ? 'Base' : 'Sucursal Central',
          BRANCH_CODE.toLowerCase(),
          s.base_address,
        ],
      );
      if (s.legal_name && s.tax_id)
        await saveReceiptSettings(
          client,
          tenantId,
          {
            legalName: s.legal_name,
            taxId: s.tax_id,
            phone: null,
            footer: DEFAULT_RECEIPT_FOOTER,
            paper: 'ROLL_80',
          },
          null,
        );
      // E6: a fleet starts with its profile (out of the directory until it turns it on).
      if (s.kind === 'FLEET')
        await client.query(
          `insert into public.delivery_fleet_profiles (tenant_id, base_branch_id, listed)
           values ($1::uuid,$2::uuid,false)`,
          [tenantId, branch.rows[0].id],
        );
      for (const p of ALL_PRODUCTS)
        await client.query(
          'insert into public.tenant_products (tenant_id, product, status) values ($1::uuid,$2,$3)',
          [
            tenantId,
            p,
            plan.rows[0].products.includes(p) ? 'ACTIVE' : 'INACTIVE',
          ],
        );
      // The free trial is billing's «paid until»; the plan price is the business's monthly price.
      const paidUntil = addDays(todayIn(), trial.rows[0]?.trial_days ?? 30);
      await client.query(
        `insert into public.tenant_subscriptions (tenant_id, paid_until, monthly_price_override, notes, plan_code)
         values ($1::uuid,$2::date,$3,$4,$5)`,
        [
          tenantId,
          paidUntil,
          plan.rows[0].monthly_price,
          `Alta propia, plan ${s.plan_code}`,
          s.plan_code,
        ],
      );
      await client.query(
        `update public.seller_signups set status='CONFIRMED', confirmed_at=now(), tenant_id=$2::uuid where id=$1::uuid`,
        [s.id, tenantId],
      );
      await client.query(
        `insert into public.platform_audit_events (actor_user_id, action, tenant_id, details)
         values (null,'TENANT_SELF_SIGNUP',$1::uuid,$2::jsonb)`,
        [
          tenantId,
          JSON.stringify({ code, plan: s.plan_code, subdomain: s.subdomain }),
        ],
      );
      return { signup: { ...s, tenant_id: tenantId }, fresh: true, paidUntil };
    });

    const s = created.signup;
    const tenant = await this.db.query<{ code: string }>(
      'select code from public.tenants where id=$1::uuid',
      [s.tenant_id],
    );
    const tenantCode = tenant.rows[0].code;
    let userCode: string | null = null;
    const existing = await this.db.query<{ user_code: string }>(
      'select user_code from public.staff_users where tenant_id=$1::uuid and lower(email)=$2 limit 1',
      [s.tenant_id, s.email],
    );
    if (existing.rowCount) userCode = existing.rows[0].user_code;
    else {
      ({ userCode } = await this.staff.createSellerAdmin({
        tenantCode,
        branchCode: BRANCH_CODE,
        firstName: s.first_name,
        lastName: s.last_name,
        email: s.email,
        passwordHash: s.password_hash,
      }));
      await this.mailer
        .send({
          to: s.email,
          subject: `${s.business_name} ya está creada`,
          text: `${s.kind === 'FLEET' ? 'Tu empresa de envíos' : 'Tu tienda'} ${s.business_name} está lista${s.kind === 'FLEET' ? '' : ' para personalizar'}.\n\nPara entrar a administrarla usa:\nNegocio: ${tenantCode}\nSucursal: ${BRANCH_CODE}\nUsuario: ${userCode}\nY la contraseña que elegiste.`,
          html: `<p>${s.kind === 'FLEET' ? 'Tu empresa de envíos' : 'Tu tienda'} <strong>${escapeHtml(s.business_name)}</strong> está lista${s.kind === 'FLEET' ? '' : ' para personalizar'}.</p><p>Para entrar a administrarla usa:<br>Negocio: <strong>${tenantCode}</strong><br>Sucursal: <strong>${BRANCH_CODE}</strong><br>Usuario: <strong>${userCode}</strong><br>Y la contraseña que elegiste.</p>`,
        })
        .catch((e: unknown) => this.logger.error(`welcome mail: ${String(e)}`));
    }
    return {
      businessName: s.business_name,
      tenantCode,
      branchCode: BRANCH_CODE,
      userCode,
      email: s.email,
      kind: s.kind === 'FLEET' ? 'FLEET' : 'STORE',
    };
  }
}

function escapeHtml(v: string) {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
