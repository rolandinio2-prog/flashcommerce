'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  getMarketplaceStores,
  searchMarketplace,
  type BusinessCategory,
  type MarketplaceSearch,
  type MarketplaceStore,
} from '../../../lib/flash-api';
import s from './store-directory.module.css';

const CATEGORY_LABELS: Record<BusinessCategory, string> = {
  COMIDA: 'Comida', MERCADO: 'Mercado', FARMACIA: 'Farmacia', ROPA: 'Ropa',
  TECNOLOGIA: 'Tecnología', HOGAR: 'Hogar', BELLEZA: 'Belleza', OTROS: 'Otros',
};

type View = 'inicio' | 'buscar' | 'vivo' | 'pedidos';

const money = (value: number, currency = 'BOB') =>
  `${currency === 'BOB' ? 'Bs' : currency} ${value.toLocaleString('es-BO', { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Where a store opens: its only branch's catalog, or the branch picker. */
function storeHref(store: MarketplaceStore) {
  const open = store.branches.filter((b) => b.open);
  const pool = open.length ? open : store.branches;
  return pool.length === 1
    ? `/menu/${encodeURIComponent(store.code)}/${encodeURIComponent(pool[0].code)}`
    : `/menu/${encodeURIComponent(store.code)}`;
}

/** Store card facts from its open branches: best delivery time, cheapest delivery, smallest minimum. */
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

function Icon({ name }: { name: 'home' | 'search' | 'live' | 'orders' }) {
  const d = {
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4.3-4.3',
    live: 'M4 7h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zm12 4 5-3v8l-5-3',
    orders: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  }[name];
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={s.icon} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

function StoreMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
  return logoUrl ? <img src={logoUrl} alt="" width={56} height={56} className={s.logo} /> : <span aria-hidden="true" className={s.logoText}>{name.trim().charAt(0).toUpperCase()}</span>;
}

function StoreCard({ store }: { store: MarketplaceStore }) {
  const f = storeFacts(store);
  const meta = [
    CATEGORY_LABELS[store.category],
    f.delivery && f.feeFrom !== null ? (f.feeFrom === 0 ? 'Envío gratis' : `Envío desde ${money(f.feeFrom)}`) : null,
    f.delivery && f.minimum ? `Mín. ${money(f.minimum)}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <a href={storeHref(store)} className={`${s.store} ${f.open ? '' : s.closed}`}>
      <StoreMark name={store.name} logoUrl={store.logoUrl} />
      <div className={s.storeBody}>
        <p className={s.storeName}>
          <span>{store.name}</span>
          {store.liveNow && <span className={s.tagLive}>EN VIVO</span>}
        </p>
        <p className={s.meta}>{meta}</p>
        <div className={s.badges}>
          <span className={`${s.badge} ${f.open ? s.badgeOk : ''}`}>{f.open ? 'Abierto' : 'Cerrado por ahora'}</span>
          {f.open && f.takeaway && <span className={s.badge}>Retiro{f.pickup ? ` · ${f.pickup} min` : ''}</span>}
          {f.open && <span className={s.badge}>{f.cash ? 'QR o efectivo' : 'Pago QR'}</span>}
        </div>
      </div>
      {f.open && f.delivery && f.eta && (
        <span className={s.eta}>
          {f.eta.min}–{f.eta.max}
          <br />
          min
        </span>
      )}
    </a>
  );
}

export default function StoreDirectory() {
  const [view, setView] = useState<View>('inicio');
  const [stores, setStores] = useState<MarketplaceStore[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [category, setCategory] = useState<BusinessCategory | 'TODAS'>('TODAS');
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

  const names = useMemo(() => new Map((stores ?? []).map((st) => [st.code, st.name])), [stores]);
  const categories = useMemo(
    () => (Object.keys(CATEGORY_LABELS) as BusinessCategory[]).filter((c) => stores?.some((st) => st.category === c)),
    [stores],
  );
  const live = stores?.filter((st) => st.liveNow) ?? [];
  const visible = stores?.filter((st) => category === 'TODAS' || st.category === category) ?? [];
  // An order placed in the last 12 hours that is not finished yet.
  const current = orders.find((o) => !['COMPLETED', 'CANCELLED'].includes(o.status) && checkedAt - Date.parse(o.createdAt) < 12 * 3600_000);
  const showingSearch = term.length >= 2;

  function go(next: View) {
    setView(next);
    window.scrollTo({ top: 0 });
    if (next === 'buscar') window.setTimeout(() => searchRef.current?.focus(), 50);
  }

  return (
    <div className={s.app}>
      <div className={s.wrap}>
        <header className={s.top}>
          <p className={s.brand}>Fast<span>Pay</span></p>
          <label className={s.search}>
            <Icon name="search" />
            <span className={s.sr}>Buscar tiendas y productos</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => { setQuery(e.target.value); if (view !== 'buscar' && e.target.value.trim().length >= 2) setView('buscar'); }}
              placeholder="Buscar pollo, zapatillas, una tienda…"
              autoComplete="off"
            />
          </label>
        </header>

        {current && view !== 'pedidos' && (
          <a className={s.current} href={`/track/${encodeURIComponent(current.trackingToken)}`}>
            <span>
              <strong>Tu pedido #{current.orderNumber} · {STATUS_LABEL[current.status] ?? 'En curso'}</strong>
              <small>{names.get(current.tenant) ?? 'Tu tienda'} · {money(current.total, current.currency)}</small>
            </span>
            <span className={s.go}>Ver</span>
          </a>
        )}

        {view === 'pedidos' ? (
          <section aria-labelledby="orders-title">
            <div className={s.sectionHead}><h2 id="orders-title">Mis pedidos</h2></div>
            {!orders.length && <p className={s.empty}>Todavía no hiciste pedidos desde este teléfono.</p>}
            {orders.map((o) => (
              <a key={o.trackingToken} className={s.order} href={`/track/${encodeURIComponent(o.trackingToken)}`}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <strong>Pedido #{o.orderNumber} · {names.get(o.tenant) ?? o.tenant}</strong>
                  <span className={s.meta} style={{ display: 'block' }}>
                    {new Date(o.createdAt).toLocaleString('es-BO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {STATUS_LABEL[o.status] ?? o.status}
                  </span>
                </span>
                <span className={s.price}>{money(o.total, o.currency)}</span>
              </a>
            ))}
          </section>
        ) : view === 'buscar' || showingSearch ? (
          <section className={s.results} aria-live="polite" aria-busy={searching}>
            {!showingSearch && <p className={s.empty}>Escribe al menos 2 letras para buscar en todas las tiendas.</p>}
            {searchError && <p role="alert" className={s.error}>{searchError}</p>}
            {showingSearch && searching && !results && <p className={s.meta}>Buscando…</p>}
            {showingSearch && results && results.query === term && (
              <>
                {results.stores.length > 0 && (
                  <>
                    <h3>Tiendas</h3>
                    <ul className={s.list}>
                      {results.stores.map((st) => (
                        <li key={st.code}>
                          <a className={s.store} href={`/menu/${encodeURIComponent(st.code)}/${encodeURIComponent(st.branchCode)}`}>
                            <StoreMark name={st.name} logoUrl={st.logoUrl} />
                            <div className={s.storeBody}><p className={s.storeName}><span>{st.name}</span></p></div>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {results.products.length > 0 && (
                  <>
                    <h3>Productos</h3>
                    <ul className={s.productList}>
                      {results.products.map((p) => (
                        <li key={`${p.tenantCode}-${p.branchCode}-${p.productId}`}>
                          <a className={s.product} href={`/menu/${encodeURIComponent(p.tenantCode)}/${encodeURIComponent(p.branchCode)}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- product photo served by the API */}
                            {p.imageUrl ? <img src={p.imageUrl} alt="" width={48} height={48} className={s.thumb} /> : <span aria-hidden="true" className={s.thumb} />}
                            <span style={{ minWidth: 0 }}>
                              <strong style={{ display: 'block' }}>{p.name}</strong>
                              <span className={s.meta}>{p.tenantName}</span>
                            </span>
                            <span className={s.price}>{money(p.price, p.currency)}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {!results.stores.length && !results.products.length && (
                  <p className={s.empty}>No encontramos “{results.query}”. Prueba con otra palabra.</p>
                )}
              </>
            )}
          </section>
        ) : (
          <>
            {(view === 'vivo' || live.length > 0) && (
              <section aria-labelledby="live-title">
                <div className={s.sectionHead}><h2 id="live-title">En vivo ahora</h2></div>
                {!live.length ? (
                  <p className={s.empty}>Ninguna tienda está transmitiendo ahora. Vuelve más tarde.</p>
                ) : (
                  <div className={s.liveRow}>
                    {live.map((st) => {
                      const branch = st.branches.find((b) => b.liveNow) ?? st.branches[0];
                      return (
                        <a key={st.code} className={s.liveCard} href={`/live/${encodeURIComponent(st.code)}/${encodeURIComponent(branch.code)}`}>
                          <span className={s.tagLive}>VIVO</span>
                          <strong>{st.name}</strong>
                          <span className={s.meta} style={{ color: '#d1d5db' }}>Mira, chatea y compra en vivo</span>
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
                <section aria-labelledby="stores-title">
                  <div className={s.sectionHead}><h2 id="stores-title">Tiendas</h2></div>
                  {loadError && <p role="alert" className={s.error}>No pudimos cargar las tiendas. Revisa tu conexión y vuelve a intentarlo.</p>}
                  {!stores && !loadError && <p className={s.meta} role="status">Cargando tiendas…</p>}
                  {stores && !visible.length && <p className={s.empty}>Todavía no hay tiendas en este rubro.</p>}
                  <ul className={s.list}>
                    {visible.map((st) => <li key={st.code}><StoreCard store={st} /></li>)}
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
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
