'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  getMarketplaceStores,
  searchMarketplace,
  type BusinessCategory,
  type MarketplaceSearch,
  type MarketplaceStore,
} from '../../../lib/flash-api';
import { formatMoney } from '../../../lib/money';
import { Icon as FpIcon, type IconName } from './fp-icons';
import s from './store-directory.module.css';

/* Design v3 (design/app/fastpay-app.pen): Inicio EV2df, Buscar vz2My, Mis pedidos t1cYg. */

const CATEGORY_LABELS: Record<BusinessCategory, string> = {
  COMIDA: 'Comida', MERCADO: 'Mercado', FARMACIA: 'Farmacia', ROPA: 'Ropa',
  TECNOLOGIA: 'Tecnología', HOGAR: 'Hogar', BELLEZA: 'Belleza', OTROS: 'Otros',
};

type View = 'inicio' | 'buscar' | 'vivo' | 'pedidos';
type ResultKind = 'todo' | 'tiendas' | 'productos';

const money = formatMoney;

/** Where a store opens: its only branch's catalog, or the branch picker. */
function storeHref(store: MarketplaceStore) {
  const open = store.branches.filter((b) => b.open);
  const pool = open.length ? open : store.branches;
  return pool.length === 1
    ? `/menu/${encodeURIComponent(store.code)}/${encodeURIComponent(pool[0].code)}`
    : `/menu/${encodeURIComponent(store.code)}`;
}

/** Store row facts from its open branches: best delivery time, cheapest delivery, smallest minimum. */
function storeFacts(store: MarketplaceStore) {
  const open = store.branches.filter((b) => b.open);
  const etas = open.map((b) => b.deliveryEta).filter((e): e is { min: number; max: number } => Boolean(e));
  const fees = open.map((b) => b.deliveryFeeFrom).filter((v): v is number => typeof v === 'number');
  const mins = open.map((b) => b.minimumOrder).filter((v): v is number => typeof v === 'number');
  const pickup = open.map((b) => b.pickupMinutes).filter((v): v is number => typeof v === 'number');
  return {
    open: open.length > 0,
    delivery: open.some((b) => b.delivery),
    takeaway: open.some((b) => b.takeaway),
    cash: open.some((b) => b.cashOnDelivery),
    eta: etas.length ? { min: Math.min(...etas.map((e) => e.min)), max: Math.min(...etas.map((e) => e.max)) } : null,
    feeFrom: fees.length ? Math.min(...fees) : null,
    minimum: mins.length ? Math.min(...mins) : null,
    pickup: pickup.length ? Math.min(...pickup) : null,
  };
}

type SavedOrder = { trackingToken: string; orderNumber: string; status: string; total: number; currency: string; createdAt: string; tenant: string };

/** Orders this phone placed (each store keeps its own list in this browser), newest first. */
function savedOrders(): SavedOrder[] {
  const out: SavedOrder[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? '';
      if (!key.startsWith('flashcommerce.orderVault:v1:')) continue;
      const tenant = key.split(':')[2] ?? '';
      const list = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
      if (!Array.isArray(list)) continue;
      for (const e of list as Partial<SavedOrder>[]) {
        if (typeof e?.trackingToken === 'string' && typeof e.orderNumber === 'string' && typeof e.createdAt === 'string')
          out.push({ trackingToken: e.trackingToken, orderNumber: e.orderNumber, status: String(e.status ?? ''), total: Number(e.total ?? 0), currency: String(e.currency ?? 'BOB'), createdAt: e.createdAt, tenant });
      }
    }
  } catch {
    // storage unavailable: no saved orders on this phone
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Recibido', CONFIRMED: 'Confirmado', PREPARING: 'Preparando', READY: 'Listo',
  COMPLETED: 'Entregado', CANCELLED: 'Cancelado',
};

/** The four steps of the current-order band; the order status says how many are done. */
const STEPS = ['Confirmado', 'Preparando', 'Listo', 'Entregado'] as const;
const STEP_OF: Record<string, number> = { PENDING: 0, CONFIRMED: 1, PREPARING: 2, READY: 3, COMPLETED: 4 };

function Icon({ name, className = s.icon }: { name: IconName; className?: string }) {
  return <FpIcon name={name} className={className} />;
}

function Fact({ icon, children, tone }: { icon: IconName; children: ReactNode; tone?: 'ok' }) {
  return <span className={`${s.fact} ${tone === 'ok' ? s.factOk : ''}`}><Icon name={icon} className={s.factIcon} />{children}</span>;
}

/** "Mr. Pollo" → "MP", "Boutique Lisbeth" → "BL", "Fénix" → "FE". */
function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0]?.slice(0, 2) ?? '').toUpperCase();
}

function StoreMark({ name, logoUrl, small }: { name: string; logoUrl: string | null; small?: boolean }) {
  const cls = small ? s.logoSmall : s.logo;
  // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
  return logoUrl ? <img src={logoUrl} alt="" width={56} height={56} className={cls} /> : <span aria-hidden="true" className={`${cls} ${s.logoText}`}>{initials(name)}</span>;
}

function StoreRow({ store }: { store: MarketplaceStore }) {
  const f = storeFacts(store);
  return (
    <a href={storeHref(store)} className={`${s.row} ${f.open ? '' : s.closed}`}>
      <StoreMark name={store.name} logoUrl={store.logoUrl} />
      <span className={s.rowBody}>
        <span className={s.rowTitle}>{store.name}</span>
        <span className={s.rowSub}>{CATEGORY_LABELS[store.category]}</span>
        <span className={s.facts}>
          {!f.open && <Fact icon="timer">Cerrado por ahora</Fact>}
          {f.open && f.delivery && f.eta && <Fact icon="timer">{f.eta.min}–{f.eta.max} min</Fact>}
          {f.open && f.delivery && f.feeFrom !== null && <Fact icon="bike">{f.feeFrom === 0 ? 'Envío gratis' : `Envío desde ${money(f.feeFrom)}`}</Fact>}
          {f.open && !f.delivery && f.takeaway && <Fact icon="store">Retiro en tienda</Fact>}
          {f.open && !f.delivery && <Fact icon="wallet">{f.cash ? 'QR o efectivo' : 'Pago QR'}</Fact>}
        </span>
      </span>
    </a>
  );
}

/** The blue band: the one loud element of the app (design: "Current Order Band"). */
function CurrentOrder({ order, store, compact }: { order: SavedOrder; store: string; compact?: boolean }) {
  const done = STEP_OF[order.status] ?? 0;
  const href = `/track/${encodeURIComponent(order.trackingToken)}`;
  return (
    <section className={compact ? s.bandCompact : s.band} aria-label="Pedido en curso">
      <p className={s.bandMeta}>Pedido #{order.orderNumber} de {store}</p>
      <p className={compact ? s.bandStatusSmall : s.bandStatus}>{STATUS_LABEL[order.status] ?? 'En curso'}</p>
      <p className={s.bandLine}>Total {money(order.total, order.currency)}</p>
      {!compact && (
        <ol className={s.steps} aria-label={done ? `Paso ${done} de ${STEPS.length}` : 'Esperando confirmación'}>
          {STEPS.map((label, i) => (
            <li key={label} className={i < done ? s.stepDone : ''} aria-current={i === done - 1 ? 'step' : undefined}>{label}</li>
          ))}
        </ol>
      )}
      <a className={s.bandButton} href={href}>Ver seguimiento{compact && <Icon name="chevron" className={s.factIcon} />}</a>
    </section>
  );
}

export default function StoreDirectory() {
  const [view, setView] = useState<View>('inicio');
  const [stores, setStores] = useState<MarketplaceStore[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [category, setCategory] = useState<BusinessCategory | 'TODAS'>('TODAS');
  const [kind, setKind] = useState<ResultKind>('todo');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MarketplaceSearch | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [orders, setOrders] = useState<SavedOrder[]>([]);
  const [checkedAt, setCheckedAt] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    getMarketplaceStores(controller.signal)
      .then((r) => setStores(r.stores))
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    const refreshOrders = () => { setOrders(savedOrders()); setCheckedAt(Date.now()); };
    refreshOrders();
    window.addEventListener('focus', refreshOrders);
    return () => { controller.abort(); window.removeEventListener('focus', refreshOrders); };
  }, []);

  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      setSearchError('');
      searchMarketplace(term, controller.signal)
        .then(setResults)
        .catch(() => { if (!controller.signal.aborted) setSearchError('No pudimos buscar ahora. Intenta de nuevo.'); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term]);

  const byCode = useMemo(() => new Map((stores ?? []).map((st) => [st.code, st])), [stores]);
  const categories = useMemo(
    () => (Object.keys(CATEGORY_LABELS) as BusinessCategory[]).filter((c) => stores?.some((st) => st.category === c)),
    [stores],
  );
  const live = stores?.filter((st) => st.liveNow) ?? [];
  const visible = stores?.filter((st) => category === 'TODAS' || st.category === category) ?? [];
  // An order placed in the last 12 hours that is not finished yet.
  const current = orders.find((o) => !['COMPLETED', 'CANCELLED'].includes(o.status) && checkedAt - Date.parse(o.createdAt) < 12 * 3600_000);
  const past = orders.filter((o) => o !== current);
  const showingSearch = term.length >= 2;
  const storeName = (code: string) => byCode.get(code)?.name ?? code;

  function go(next: View) {
    setView(next);
    window.scrollTo({ top: 0 });
    if (next === 'buscar') window.setTimeout(() => searchRef.current?.focus(), 50);
  }

  const searchField = (
    <label className={`${s.search} ${view === 'buscar' ? s.searchActive : ''}`}>
      <Icon name="search" />
      <span className={s.sr}>Buscar tiendas y productos</span>
      <input
        ref={searchRef}
        type="search"
        value={query}
        onChange={(e) => { setQuery(e.target.value); if (view !== 'buscar' && e.target.value.trim().length >= 2) setView('buscar'); }}
        placeholder="Pollo, poleras, una tienda…"
        autoComplete="off"
      />
      {query && (
        <button type="button" className={s.clear} aria-label="Borrar búsqueda" onClick={() => { setQuery(''); searchRef.current?.focus(); }}>
          <Icon name="cancel" />
        </button>
      )}
    </label>
  );

  const searching_ = view === 'buscar';

  return (
    <div className={`${s.app} ${view === 'inicio' || view === 'pedidos' ? s.appGray : ''}`}>
      <div className={s.wrap}>
        {view === 'inicio' ? (
          <header className={s.top}>
            <p className={s.brand}>FastPay</p>
            {searchField}
          </header>
        ) : searching_ ? (
          <header className={s.top}>
            <h1 className={s.title}>Buscar</h1>
            {searchField}
          </header>
        ) : (
          <header className={s.top}>
            <h1 className={s.title}>{view === 'pedidos' ? 'Mis pedidos' : 'En vivo ahora'}</h1>
          </header>
        )}

        {view === 'pedidos' ? (
          <>
            {current && (
              <section className={s.section} aria-labelledby="current-title">
                <h2 id="current-title" className={s.sectionTitle}>En curso</h2>
                <CurrentOrder order={current} store={storeName(current.tenant)} compact />
              </section>
            )}
            <section className={s.section} aria-labelledby="orders-title">
              <h2 id="orders-title" className={s.sectionTitle}>{current ? 'Anteriores' : 'Tus pedidos'}</h2>
              {!orders.length && (
                <div className={s.empty}>
                  <p className={s.rowSub}>Todavía no hiciste pedidos desde este teléfono.</p>
                  <button type="button" className={s.emptyAction} onClick={() => go('inicio')}>Ver tiendas</button>
                </div>
              )}
              {past.length > 0 && (
                <ul className={s.box}>
                  {past.map((o) => {
                    const st = byCode.get(o.tenant);
                    const cancelled = o.status === 'CANCELLED';
                    return (
                      <li key={o.trackingToken}>
                        <a className={s.pastOrder} href={`/track/${encodeURIComponent(o.trackingToken)}`}>
                          <span className={s.pastHead}>
                            <StoreMark name={st?.name ?? o.tenant} logoUrl={st?.logoUrl ?? null} small />
                            <span className={s.rowBody}>
                              <span className={s.rowTitle}>{st?.name ?? o.tenant}</span>
                              <span className={s.rowSub}>Pedido #{o.orderNumber}, {new Date(o.createdAt).toLocaleDateString('es-BO', { day: 'numeric', month: 'long' })}</span>
                            </span>
                            <span className={`${s.total} ${cancelled ? s.totalMuted : ''}`}>{money(o.total, o.currency)}</span>
                          </span>
                          <Fact icon={cancelled ? 'cancel' : o.status === 'COMPLETED' ? 'check' : 'timer'} tone={o.status === 'COMPLETED' ? 'ok' : undefined}>
                            {cancelled ? 'Cancelado' : STATUS_LABEL[o.status] ?? o.status}
                          </Fact>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        ) : searching_ ? (
          <section className={s.results} aria-live="polite" aria-busy={searching}>
            {showingSearch && (
              <div className={s.chips} role="group" aria-label="Tipo de resultado">
                {([['todo', 'Todo'], ['tiendas', 'Tiendas'], ['productos', 'Productos']] as const).map(([k, label]) => (
                  <button key={k} type="button" className={s.chip} aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</button>
                ))}
              </div>
            )}
            {!showingSearch && <p className={s.empty}>Escribe al menos 2 letras para buscar en todas las tiendas.</p>}
            {searchError && <p role="alert" className={s.error}>{searchError}</p>}
            {showingSearch && searching && !results && <p className={s.rowSub} role="status">Buscando…</p>}
            {showingSearch && results && results.query === term && (
              <>
                {kind !== 'productos' && results.stores.length > 0 && (
                  <section className={s.section}>
                    <h2 className={s.sectionTitle}>Tiendas</h2>
                    <ul className={s.list}>
                      {results.stores.map((st) => {
                        const full = byCode.get(st.code);
                        return (
                          <li key={st.code}>
                            {full ? <StoreRow store={full} /> : (
                              <a className={s.row} href={`/menu/${encodeURIComponent(st.code)}/${encodeURIComponent(st.branchCode)}`}>
                                <StoreMark name={st.name} logoUrl={st.logoUrl} />
                                <span className={s.rowBody}><span className={s.rowTitle}>{st.name}</span></span>
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
                {kind !== 'tiendas' && results.products.length > 0 && (
                  <section className={s.section}>
                    <h2 className={s.sectionTitle}>Productos</h2>
                    <ul className={s.list}>
                      {results.products.map((p) => (
                        <li key={`${p.tenantCode}-${p.branchCode}-${p.productId}`}>
                          <a className={s.row} href={`/menu/${encodeURIComponent(p.tenantCode)}/${encodeURIComponent(p.branchCode)}`}>
                            <span className={s.rowBody}>
                              <span className={s.rowTitle}>{p.name}</span>
                              <span className={s.rowSub}>{p.tenantName}</span>
                            </span>
                            <span className={s.price}>{money(p.price, p.currency)}</span>
                            <span className={s.go} aria-hidden="true"><Icon name="chevron" /></span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {!results.stores.length && !results.products.length ? (
                  <p className={s.empty}>No encontramos “{results.query}”. Prueba con otra palabra.</p>
                ) : (kind === 'tiendas' && !results.stores.length) || (kind === 'productos' && !results.products.length) ? (
                  <p className={s.empty}>No encontramos {kind} para “{results.query}”. Prueba con Todo u otra palabra.</p>
                ) : null}
              </>
            )}
          </section>
        ) : (
          <>
            {view === 'inicio' && current && <CurrentOrder order={current} store={storeName(current.tenant)} />}

            {(view === 'vivo' || live.length > 0) && (
              <section className={s.section} aria-labelledby="live-title">
                <h2 id="live-title" className={view === 'vivo' ? s.sr : s.sectionTitle}>En vivo ahora</h2>
                {!live.length ? (
                  <p className={s.empty}>Ninguna tienda está transmitiendo ahora. Vuelve más tarde.</p>
                ) : (
                  <div className={s.liveRow}>
                    {live.map((st) => {
                      const branch = st.branches.find((b) => b.liveNow) ?? st.branches[0];
                      return (
                        <a key={st.code} className={s.liveTile} href={`/live/${encodeURIComponent(st.code)}/${encodeURIComponent(branch.code)}`}>
                          <span className={s.liveImage}>
                            <span className={s.tagLive}>En vivo</span>
                            <StoreMark name={st.name} logoUrl={st.logoUrl} />
                          </span>
                          <span className={s.rowTitle}>{st.name}</span>
                          <span className={s.rowSub}>Compra en vivo</span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {view === 'inicio' && (
              <>
                {categories.length > 1 && (
                  <div className={s.chips} role="group" aria-label="Rubros">
                    {(['TODAS', ...categories] as const).map((c) => (
                      <button key={c} type="button" className={s.chip} aria-pressed={category === c} onClick={() => setCategory(c)}>
                        {c === 'TODAS' ? 'Todas' : CATEGORY_LABELS[c]}
                      </button>
                    ))}
                  </div>
                )}
                <section className={s.section} aria-labelledby="stores-title">
                  <h2 id="stores-title" className={s.sectionTitle}>Tiendas</h2>
                  {loadError && <p role="alert" className={s.error}>No pudimos cargar las tiendas. Revisa tu conexión y vuelve a intentarlo.</p>}
                  {!stores && !loadError && <p className={s.rowSub} role="status">Cargando tiendas…</p>}
                  {stores && !visible.length && <p className={s.empty}>Todavía no hay tiendas en este rubro.</p>}
                  <ul className={s.list}>
                    {visible.map((st) => <li key={st.code}><StoreRow store={st} /></li>)}
                  </ul>
                </section>
              </>
            )}
          </>
        )}
      </div>

      <nav className={s.nav} aria-label="Navegación principal">
        {([['inicio', 'Inicio', 'home'], ['buscar', 'Buscar', 'search'], ['vivo', 'En vivo', 'live'], ['pedidos', 'Pedidos', 'orders']] as const).map(([v, label, icon]) => (
          <button key={v} type="button" className={s.navBtn} aria-current={view === v ? 'page' : undefined} onClick={() => go(v)}>
            <Icon name={icon} className={s.navIcon} />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
