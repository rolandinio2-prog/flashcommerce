'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  getMarketplaceLive, getMarketplaceStores,
  type BusinessCategory, type FlashOrderStatus, type MarketplaceLive, type MarketplaceStore,
} from '../../../lib/flash-api';
import { canNotify } from '../../../lib/customer-push';
import { formatMoney } from '../../../lib/money';
import {
  AuctionHow, AuctionRow, LiveFeature, LiveReel, MarketBar, MarketFooter, PageHead, RUBROS, SearchForm, StoreCard, StoreLogo, StoreRows, liveHref,
} from './marketplace-shared';
import { Icon } from './fp-icons';
import { RemindButton } from './live-follow';
import { orderLabel, useSavedOrders } from './saved-orders';
import s from './marketplace.module.css';

/* M3 «Enlaces pendientes» (design/marketplace/fastpay-marketplace.pen):
   Todas las tiendas mcas7 / CzXbP, Mis pedidos alsdC / JrvCQ (vacío z0oWK / cL6rA). */

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${s.page} ${s.pageInner}`}>
      <MarketBar back="/tiendas" search={<SearchForm />} />
      <main className={s.content}>{children}</main>
      <MarketFooter />
    </div>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** «Hoy, 19:00», «Mañana, 19:00» or «Miércoles 30 dic, 20:00». */
function startsAt(iso: string) {
  const d = new Date(iso);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  const time = d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (days === 0) return `Hoy, ${time}`;
  if (days === 1) return `Mañana, ${time}`;
  const weekday = d.toLocaleDateString('es-BO', { weekday: 'long' });
  const month = d.toLocaleDateString('es-BO', { month: 'short' }).replace('.', '');
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${d.getDate()} ${month}, ${time}`;
}

/** «Avisarme» only where the phone can notify; elsewhere the page of the scheduled live, where the video appears. */
function UpcomingLives({ lives }: { lives: NonNullable<MarketplaceLive['upcoming']> }) {
  const notify = canNotify();
  return (
    <section className={s.pageSection} aria-labelledby="upcoming">
      <h2 id="upcoming" className={s.pageSectionTitle}>Próximos vivos</h2>
      <p className={s.sectionText}>{notify ? 'Toca «Avisarme» y te mandamos un aviso cuando empiece.' : 'Abre el vivo a esa hora: el video aparece solo cuando la tienda empieza.'}</p>
      <ul className={s.upcoming}>
        {lives.map((u) => {
          const href = liveHref(u.store.code, u.store.branchCode);
          return (
            <li key={u.id} className={s.upcomingCard}>
              <a className={s.upcomingLink} href={href}>
                <StoreLogo name={u.store.name} logoUrl={u.store.logoUrl} color={u.store.brandColor} />
                <span className={s.upcomingText}><span className={s.upcomingWhen}>{startsAt(u.scheduledFor)}</span><span className={s.upcomingTitle}>{u.title}</span><span className={s.storeRubro}>{u.store.name}</span></span>
                {!notify && <span className={s.upcomingButton}>Ver el vivo</span>}
              </a>
              {notify && <RemindButton tenant={u.store.code} sessionId={u.id} className={s.upcomingButton} label="Avisarme" about={u.title} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** T6 «En vivo y subastas» (design/web: B0LjpW computadora, A5jGo celular, f0bA6 sin vivos). */
export function MarketplaceLives() {
  const [feed, setFeed] = useState<MarketplaceLive | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    // Every minute, and when an auction's time is up: a late bid may have extended it.
    const load = () => getMarketplaceLive(controller.signal)
      .then((f) => { setFeed(f); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    load();
    const t = window.setInterval(load, 60_000);
    return () => { controller.abort(); window.clearInterval(t); };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const lives = feed?.lives ?? [];
  const auctions = feed?.auctions ?? [];
  const upcoming = feed?.upcoming ?? [];
  const quiet = Boolean(feed && !lives.length && !auctions.length);
  const [stores, setStores] = useState<MarketplaceStore[]>([]);
  useEffect(() => {
    if (!quiet) return;
    const controller = new AbortController();
    getMarketplaceStores(controller.signal).then((r) => setStores(r.stores)).catch(() => { /* the link to every store stays in the bar */ });
    return () => controller.abort();
  }, [quiet]);
  const summary = quiet ? `Ahora no hay vivos ni subastas.${upcoming.length ? ' Estos son los próximos.' : ''}` : [
    lives.length ? plural(lives.length, 'vivo al aire', 'vivos al aire') : '',
    auctions.length ? plural(auctions.length, 'subasta en curso', 'subastas en curso') : '',
  ].filter(Boolean).join(' y ') || null;

  return (
    <Shell>
      <PageHead crumb="En vivo y subastas" title="En vivo y subastas" summary={summary} />
      {failed && !feed && (
        <div role="alert" className={s.error}>
          <p>No pudimos cargar los vivos. Revisa tu conexión y vuelve a intentarlo.</p>
          <button type="button" className={s.emptyAction} onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>Reintentar</button>
        </div>
      )}
      {!feed && !failed && <p className={s.sectionText} role="status">Cargando vivos…</p>}
      {(lives.length > 0 || auctions.length > 0) && (
        <div className={`${s.livesNow} ${lives.length > 0 && auctions.length > 0 ? s.livesNowTwo : ''}`}>
          {lives.length > 0 && (
            <section className={s.pageSection} aria-labelledby="on-air">
              <h2 id="on-air" className={s.pageSectionTitle}>Al aire ahora</h2>
              <p className={s.sectionText}>Entra al vivo y pide con «Lo quiero».</p>
              {lives.length === 1 ? <LiveFeature live={lives[0]} /> : <ul className={s.reelGrid}>{lives.map((l) => <li key={l.id}><LiveReel live={l} /></li>)}</ul>}
            </section>
          )}
          {auctions.length > 0 && (
            <section className={s.pageSection} aria-labelledby="auctions">
              <h2 id="auctions" className={s.pageSectionTitle}>Subastas en curso</h2>
              <p className={s.sectionText}>Puja antes de que termine el tiempo.</p>
              <ul className={s.auctionRows}>{auctions.map((a) => <li key={a.id}><AuctionRow auction={a} onEnd={reload} /></li>)}</ul>
              <AuctionHow />
            </section>
          )}
        </div>
      )}
      {upcoming.length > 0 && <UpcomingLives lives={upcoming} />}
      {quiet && <div className={s.wayOut}><StoreRows title="Mientras tanto, mira las tiendas" stores={stores} /></div>}
    </Shell>
  );
}

const PAGE = 12;

/** M3 «Todas las tiendas» (design: mcas7, CzXbP): every verified store, filtered by rubro. */
export function MarketplaceStores() {
  const [stores, setStores] = useState<MarketplaceStore[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [rubro, setRubro] = useState<BusinessCategory | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getMarketplaceStores(controller.signal)
      .then((r) => { setStores(r.stores); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  const categories = (Object.keys(RUBROS) as BusinessCategory[]).filter((c) => stores?.some((st) => st.category === c));
  const list = (stores ?? []).filter((st) => !rubro || st.category === rubro);
  const summary = stores ? `${plural(list.length, 'tienda', 'tiendas')}${rubro ? ` de ${RUBROS[rubro].label}` : ' de Santa Cruz'}` : null;

  const pick = (c: BusinessCategory | null) => { setRubro(c); setShown(PAGE); };

  return (
    <Shell>
      <PageHead crumb="Tiendas" title="Tiendas en FastPay" summary={summary} />
      {categories.length > 1 && (
        <div className={s.chipRow} role="group" aria-label="Rubro">
          <button type="button" className={`${s.chipButton} ${!rubro ? s.chipOn : ''}`} aria-pressed={!rubro} onClick={() => pick(null)}>Todas</button>
          {categories.map((c) => (
            <button key={c} type="button" className={`${s.chipButton} ${rubro === c ? s.chipOn : ''}`} aria-pressed={rubro === c} onClick={() => pick(c)}>{RUBROS[c].label}</button>
          ))}
        </div>
      )}
      {failed && !stores && (
        <div role="alert" className={s.error}>
          <p>No pudimos cargar las tiendas. Revisa tu conexión y vuelve a intentarlo.</p>
          <button type="button" className={s.emptyAction} onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>Reintentar</button>
        </div>
      )}
      {!stores && !failed && <p className={s.sectionText} role="status">Cargando tiendas…</p>}
      {stores && !list.length && <p className={s.empty}>Todavía no hay tiendas abiertas. Vuelve pronto.</p>}
      <ul className={s.storeGrid}>
        {list.slice(0, shown).map((st) => <li key={st.code}><StoreCard store={st} /></li>)}
      </ul>
      {list.length > shown && (
        <button type="button" className={s.moreButton} onClick={() => setShown((n) => n + PAGE)}>Ver más tiendas</button>
      )}
    </Shell>
  );
}

/* Tones as in alsdC / JrvCQ: neutral «En camino» (fondo + tinta), «Preparando» (primario-suave),
   «Entregado» (fondo + ok). «Cancelado» has no design: neutral in piedra. */
const STATUS_TONE: Record<FlashOrderStatus, string> = {
  PENDING: s.orderToneNeutral,
  CONFIRMED: s.statusLive,
  PREPARING: s.statusLive,
  READY: s.orderToneNeutral,
  COMPLETED: s.orderToneDone,
  CANCELLED: s.statusClosed,
};

/** «hoy, 10:15», «ayer, 18:40» or «12 de diciembre». */
function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x: Date) => x.toDateString();
  const now = new Date();
  const yesterday = new Date(now.getTime() - 86_400_000);
  const time = d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (day(d) === day(now)) return `hoy, ${time}`;
  if (day(d) === day(yesterday)) return `ayer, ${time}`;
  return d.toLocaleDateString('es-BO', { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

/** M3 «Mis pedidos» (design: alsdC, JrvCQ; sin pedidos z0oWK, cL6rA): the orders saved in this browser
    across every store, with their current status. */
export function MarketplaceOrders() {
  const { orders, failed, retry } = useSavedOrders();
  const [stores, setStores] = useState<MarketplaceStore[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    getMarketplaceStores(controller.signal).then((r) => setStores(r.stores)).catch(() => { /* names fall back to the order */ });
    return () => controller.abort();
  }, []);

  const byCode = useMemo(() => new Map(stores.map((st) => [st.code, st])), [stores]);

  return (
    <Shell>
      <PageHead crumb="Mis pedidos" title="Mis pedidos" summary="Los pedidos que hiciste desde este navegador, en todas las tiendas." />
      {!orders && <p className={s.sectionText} role="status">Cargando tus pedidos…</p>}
      {orders && !orders.length && (
        <div className={`${s.emptyBox} ${s.ordersEmpty}`}>
          <Icon name="bag" size={32} className={s.ordersEmptyIcon} />
          <p className={s.emptyTitle}>Todavía no hiciste pedidos desde este navegador</p>
          <p className={s.sectionText}>Cuando compres en una tienda, tu pedido aparecerá aquí para que veas cómo va.</p>
          <a href="/tiendas/todas" className={s.emptyCta}>Ver tiendas</a>
        </div>
      )}
      {orders && orders.length > 0 && (
        <>
          {failed && (
            <div role="alert" className={`${s.error} ${s.ordersError}`}>
              <p>No pudimos actualizar el estado de tus pedidos. Revisa tu conexión y vuelve a intentarlo.</p>
              <button type="button" className={s.emptyAction} onClick={retry}>Reintentar</button>
            </div>
          )}
          <ul className={s.orderList}>
            {orders.map((o) => {
              const store = byCode.get(o.tenant);
              const name = store?.name ?? o.tenantName ?? o.tenant;
              const tone = (!o.missing && STATUS_TONE[o.status as FlashOrderStatus]) || s.statusClosed;
              return (
                <li key={o.trackingToken} className={s.orderRow}>
                  <StoreLogo name={name} logoUrl={store?.logoUrl ?? null} color={store?.brandColor} />
                  <span className={s.orderText}>
                    <span className={s.storeName}>{name}</span>
                    <span className={s.storeRubro}>Pedido #{o.orderNumber}, {when(o.createdAt)}</span>
                  </span>
                  <span className={s.orderTotal}>{formatMoney(o.total, o.currency)}</span>
                  <span className={`${s.status} ${tone} ${s.orderStatus}`}>{orderLabel(o)}</span>
                  {o.missing ? <span aria-hidden="true" className={`${s.orderButton} ${s.orderNoButton}`}>Ver pedido</span> : <a href={`/track/${encodeURIComponent(o.trackingToken)}`} className={s.orderButton}>Ver pedido<span className={s.sr}> #{o.orderNumber} de {name}</span></a>}
                </li>
              );
            })}
          </ul>
          <p className={s.orderNote}>Se guardan en este navegador. Si borras los datos del navegador o entras desde otro equipo, no los verás aquí.</p>
        </>
      )}
    </Shell>
  );
}
