import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import {
  type DnsRecord,
  type DomainProviderName,
  type ProviderState,
  cnameTarget,
  domainProvider,
  opensStore,
  providerCheck,
  providerCreate,
  providerDelete,
  providerError,
} from './custom-domains';
import type { PlatformPrincipal } from './platform-auth.service';
import {
  customDomainProblem,
  normalizeHostname,
  setActiveCustomHosts,
} from './store-domains';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_DOMAINS_PER_TENANT = 2;
/** Failed checks in a row (one every 5 minutes) before the links leave the domain. */
export const UNREACHABLE_AFTER = 3;

interface DomainRow {
  id: string;
  hostname: string;
  provider: DomainProviderName;
  provider_id: string | null;
  status: string;
  ssl_status: string | null;
  dns_records: DnsRecord[];
  error_message: string | null;
  last_checked_at: string | null;
  activated_at: string | null;
  created_at: string;
  unreachable_since: string | null;
}

const COLS = `id::text, hostname, provider, provider_id, status, ssl_status, dns_records, error_message,
  last_checked_at::text, activated_at::text, created_at::text, unreachable_since::text`;

/** Custom domains per business: add, check, remove; and which host opens which store. */
@Injectable()
export class CustomDomainsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(CustomDomainsService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private checking = false;
  private refreshes = 0;
  private applied = 0;

  constructor(private readonly db: DatabaseService) {}

  onApplicationBootstrap() {
    void this.refreshHosts();
    // Keeps the API's store origins in step across restarts and other replicas; checks pending domains and
    // that the active ones still open their store.
    this.timer = setInterval(() => {
      void this.refreshHosts();
      void this.checkAll();
    }, 5 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** One round at a time: a slow provider must not pile them up, nor count the same failure twice. */
  private async checkAll() {
    if (this.checking) return;
    this.checking = true;
    try {
      await Promise.all([this.checkPending(), this.checkActive()]);
    } catch (e) {
      this.logger.error(`CUSTOM_DOMAINS_CHECK_FAILED ${providerError(e)}`);
    } finally {
      this.checking = false;
    }
  }

  /**
   * Origins the API trusts. A domain that the provider says points elsewhere may already belong to someone else; one
   * that only does not answer keeps its trust, because the failure can be ours.
   */
  async refreshHosts() {
    const turn = ++this.refreshes;
    try {
      const r = await this.db.query<{ hostname: string }>(
        `select d.hostname from public.tenant_custom_domains d join public.tenants t on t.id=d.tenant_id
          where d.status='ACTIVE' and t.status='ACTIVE' and d.lost_since is null`,
      );
      // A slower, older read must not undo a newer one.
      if (turn < this.applied) return;
      this.applied = turn;
      setActiveCustomHosts(r.rows.map((x) => x.hostname));
    } catch (e) {
      this.logger.error(
        `CUSTOM_DOMAINS_REFRESH_FAILED ${e instanceof Error ? e.message : ''}`,
      );
    }
  }

  private view(d: DomainRow) {
    return {
      id: d.id,
      hostname: d.hostname,
      provider: d.provider,
      status: d.status,
      sslStatus: d.ssl_status,
      dnsRecords: d.dns_records,
      error: d.error_message,
      lastCheckedAt: d.last_checked_at,
      activatedAt: d.activated_at,
      /** Since when it does not open the store; its links use the subdomain meanwhile. */
      unreachableSince: d.unreachable_since,
      createdAt: d.created_at,
      url: `https://${d.hostname}`,
    };
  }

  private id(v: string) {
    if (!UUID.test(v)) throw new BadRequestException('id no es válido.');
    return v;
  }

  async list(tenantIdInput: string) {
    const tenantId = this.id(tenantIdInput);
    const r = await this.db.query<DomainRow>(
      `select ${COLS} from public.tenant_custom_domains where tenant_id=$1::uuid order by created_at`,
      [tenantId],
    );
    return {
      provider: domainProvider(),
      cnameTarget: cnameTarget(),
      max: MAX_DOMAINS_PER_TENANT,
      domains: r.rows.map((d) => this.view(d)),
    };
  }

  private async save(
    d: Pick<DomainRow, 'id' | 'hostname' | 'provider'>,
    s: ProviderState,
  ) {
    const saved = await this.db.query(
      `update public.tenant_custom_domains set provider_id=coalesce($2, provider_id), status=$3::varchar, ssl_status=$4,
              dns_records=$5::jsonb, error_message=$6, last_checked_at=now(),
              activated_at=case when $3::varchar='ACTIVE' then coalesce(activated_at, now()) else null end, updated_at=now()
        where id=$1::uuid`,
      [
        d.id,
        s.providerId,
        s.status,
        s.sslStatus,
        JSON.stringify(s.records),
        s.error,
      ],
    );
    if (!saved.rowCount)
      await this.forget(d.provider, d.hostname, s.providerId);
  }

  /** Takes it out of the provider, unless the domain was added again meanwhile. */
  private async forget(
    provider: DomainProviderName,
    hostname: string,
    providerId: string | null,
  ) {
    try {
      const again = await this.db.query(
        'select 1 from public.tenant_custom_domains where hostname=$1',
        [hostname],
      );
      if (!again.rowCount) await providerDelete(provider, providerId);
    } catch (e) {
      // It is already removed here. Added again, it takes the record that stayed there.
      this.logger.error(
        `CUSTOM_DOMAIN_DELETE_FAILED ${hostname} ${providerError(e)}`,
      );
    }
  }

  async add(
    actor: PlatformPrincipal,
    tenantIdInput: string,
    input: { hostname?: unknown },
  ) {
    const tenantId = this.id(tenantIdInput);
    const provider = domainProvider();
    if (!provider)
      throw new ServiceUnavailableException(
        'Los dominios propios todavía no están disponibles en la plataforma.',
      );
    const hostname = normalizeHostname(input?.hostname);
    const problem = customDomainProblem(hostname);
    if (problem) throw new BadRequestException(problem);
    const id = await this.db.withTransaction(async (c) => {
      const t = await c.query(
        'select 1 from public.tenants where id=$1::uuid for update',
        [tenantId],
      );
      if (!t.rowCount) throw new NotFoundException('Negocio no encontrado.');
      const n = await c.query<{ n: number }>(
        'select count(*)::int as n from public.tenant_custom_domains where tenant_id=$1::uuid',
        [tenantId],
      );
      if (n.rows[0].n >= MAX_DOMAINS_PER_TENANT)
        throw new ConflictException(
          `Cada negocio puede tener hasta ${MAX_DOMAINS_PER_TENANT} dominios.`,
        );
      const taken = await c.query(
        'select 1 from public.tenant_custom_domains where hostname=$1',
        [hostname],
      );
      if (taken.rowCount)
        throw new ConflictException(
          'Ese dominio ya está registrado en la plataforma.',
        );
      const r = await c.query<{ id: string }>(
        `insert into public.tenant_custom_domains (tenant_id, hostname, provider, created_by_platform_user_id)
         values ($1::uuid,$2,$3,$4::uuid) returning id::text`,
        [tenantId, hostname, provider, actor.userId],
      );
      await c.query(
        "insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,'CUSTOM_DOMAIN_ADDED',$2::uuid,$3::jsonb)",
        [actor.userId, tenantId, JSON.stringify({ hostname })],
      );
      return r.rows[0].id;
    });
    try {
      await this.save(
        { id, hostname, provider },
        await providerCreate(provider, hostname),
      );
    } catch (e) {
      // Nothing half-registered: the provider refused it.
      await this.db.query(
        'delete from public.tenant_custom_domains where id=$1::uuid',
        [id],
      );
      this.logger.error(
        `CUSTOM_DOMAIN_CREATE_FAILED ${hostname} ${e instanceof Error ? e.message : ''}`,
      );
      throw new BadRequestException(
        `El proveedor no aceptó el dominio: ${e instanceof Error ? e.message : 'error desconocido'}`.slice(
          0,
          300,
        ),
      );
    }
    return this.list(tenantId);
  }

  /** Asks the provider for the current state (DNS and certificate). */
  async check(tenantIdInput: string, domainIdInput: string) {
    const tenantId = this.id(tenantIdInput);
    const d = await this.one(tenantId, this.id(domainIdInput));
    try {
      // An active one is not taken down here: it is opened, and its links decide where to go.
      if (d.status === 'ACTIVE') await this.checkActive(d.id);
      else
        await this.save(
          d,
          await providerCheck(d.provider, d.provider_id, d.hostname),
        );
    } catch (e) {
      await this.checkFailed(d.id, e);
    }
    await this.refreshHosts();
    return this.list(tenantId);
  }

  /** Leaves the reason, and the domain last in line for the next round. */
  private async checkFailed(id: string, e: unknown) {
    await this.db.query(
      'update public.tenant_custom_domains set error_message=$2, last_checked_at=now() where id=$1::uuid',
      [id, providerError(e)],
    );
  }

  async remove(
    actor: PlatformPrincipal,
    tenantIdInput: string,
    domainIdInput: string,
  ) {
    const tenantId = this.id(tenantIdInput);
    const d = await this.one(tenantId, this.id(domainIdInput));
    // First here: a check that is running finds it gone and cleans what it registered.
    const removed = await this.db.withTransaction(async (c) => {
      const r = await c.query<{ provider_id: string | null }>(
        'delete from public.tenant_custom_domains where id=$1::uuid returning provider_id',
        [d.id],
      );
      if (!r.rowCount) throw new NotFoundException('Dominio no encontrado.');
      await c.query(
        "insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,'CUSTOM_DOMAIN_REMOVED',$2::uuid,$3::jsonb)",
        [actor.userId, tenantId, JSON.stringify({ hostname: d.hostname })],
      );
      return r.rows[0];
    });
    await this.refreshHosts();
    await this.forget(d.provider, d.hostname, removed.provider_id);
    return this.list(tenantId);
  }

  private async one(tenantId: string, id: string) {
    const r = await this.db.query<DomainRow>(
      `select ${COLS} from public.tenant_custom_domains where tenant_id=$1::uuid and id=$2::uuid`,
      [tenantId, id],
    );
    if (!r.rowCount) throw new NotFoundException('Dominio no encontrado.');
    return r.rows[0];
  }

  /** Pending Cloudflare domains are re-checked in the background (DNS can take hours). */
  private async checkPending() {
    if (domainProvider() !== 'CLOUDFLARE') return;
    const r = await this.db.query<DomainRow>(
      `select ${COLS} from public.tenant_custom_domains
        where provider='CLOUDFLARE' and status='PENDING' and created_at > now() - interval '14 days'
        order by last_checked_at nulls first limit 20`,
    );
    for (const d of r.rows) {
      try {
        await this.save(
          d,
          await providerCheck(d.provider, d.provider_id, d.hostname),
        );
      } catch (e) {
        await this.checkFailed(d.id, e).catch(() => undefined);
      }
    }
    if (r.rowCount) await this.refreshHosts();
  }

  /**
   * Opens every ACTIVE domain (or one) and asks the provider about it, which also makes the provider look again at
   * one it gave up on. After several failures in a row the store's links use its subdomain. When the provider says
   * that it points elsewhere they leave at once, and the API stops trusting it. One good answer brings both back.
   * A simulated domain is never opened.
   */
  async checkActive(
    domainId?: string,
    opens = opensStore,
    ask: typeof providerCheck = providerCheck,
  ) {
    try {
      const r = await this.db.query<{
        id: string;
        hostname: string;
        provider: DomainProviderName;
        provider_id: string | null;
        lost: boolean;
        code: string;
      }>(
        `select d.id::text, d.hostname, d.provider, d.provider_id, d.lost_since is not null as lost, t.code
           from public.tenant_custom_domains d join public.tenants t on t.id=d.tenant_id
          where d.provider='CLOUDFLARE' and d.status='ACTIVE' and t.status='ACTIVE'
            and ($1::uuid is null or d.id=$1::uuid)
          order by d.last_checked_at nulls first limit 100`,
        [domainId ?? null],
      );
      for (let i = 0; i < r.rows.length; i += 10)
        await Promise.all(
          r.rows.slice(i, i + 10).map(async (d) => {
            const [open, state] = await Promise.all([
              opens(d.hostname, d.code),
              ask(d.provider, d.provider_id, d.hostname).catch((e: unknown) =>
                providerError(e),
              ),
            ]);
            // If the provider does not answer, a working domain keeps its links, but a lost one does not get them back.
            const known = typeof state === 'string' ? null : state;
            const ok = open && (known ? known.pointsHere : !d.lost);
            const saved = await this.db.query<{
              moved: boolean;
              trust: boolean;
            }>(
              `with before as (select id, unreachable_since, lost_since from public.tenant_custom_domains where id=$1::uuid for update)
               update public.tenant_custom_domains d
                  set failed_checks = case when $2::boolean then 0 else least(d.failed_checks + 1, 1000) end,
                      unreachable_since = case when $2::boolean then null
                        when d.failed_checks + 1 >= $3::int or $8::boolean = false then coalesce(d.unreachable_since, now())
                        else d.unreachable_since end,
                      lost_since = case when $8::boolean then null
                        when $8::boolean = false then coalesce(d.lost_since, now())
                        else d.lost_since end,
                      provider_id = coalesce($4::text, d.provider_id),
                      ssl_status = coalesce($5::text, d.ssl_status),
                      dns_records = coalesce($6::jsonb, d.dns_records),
                      error_message = $7::text,
                      last_checked_at = now(), updated_at = now()
                 from before b where d.id = b.id
               returning (d.unreachable_since is null) <> (b.unreachable_since is null) as moved,
                         (d.lost_since is null) <> (b.lost_since is null) as trust`,
              [
                d.id,
                ok,
                UNREACHABLE_AFTER,
                known?.providerId ?? null,
                known?.sslStatus ?? null,
                known ? JSON.stringify(known.records) : null,
                typeof state === 'string' ? state : state.error,
                known?.pointsHere ?? null,
              ],
            );
            if (!saved.rowCount) {
              if (known)
                await this.forget(d.provider, d.hostname, known.providerId);
              return;
            }
            if (saved.rows[0].trust) await this.refreshHosts();
            if (!saved.rows[0].moved) return;
            this.logger.warn(
              `${ok ? 'CUSTOM_DOMAIN_BACK' : 'CUSTOM_DOMAIN_UNREACHABLE'} ${d.hostname}`,
            );
          }),
        );
    } catch (e) {
      this.logger.error(
        `CUSTOM_DOMAINS_CHECK_FAILED ${e instanceof Error ? e.message : ''}`,
      );
    }
  }

  /** Public: which business store a custom host opens (only ACTIVE domains). */
  async storefrontByHost(hostInput: string | undefined) {
    const hostname = normalizeHostname(hostInput);
    if (customDomainProblem(hostname))
      throw new NotFoundException('Tienda no encontrada.');
    const r = await this.db.query<{ code: string; name: string }>(
      `select t.code, t.name from public.tenant_custom_domains d join public.tenants t on t.id=d.tenant_id
        where d.hostname=$1 and d.status='ACTIVE' and t.status='ACTIVE'`,
      [hostname],
    );
    if (!r.rowCount) throw new NotFoundException('Tienda no encontrada.');
    return { tenantCode: r.rows[0].code, tenantName: r.rows[0].name };
  }
}
