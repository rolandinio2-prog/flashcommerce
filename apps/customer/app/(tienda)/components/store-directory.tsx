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
import MarketplaceHome from './marketplace-home';
import { resultHref, storeHref } from './marketplace-shared';
import s from './store-directory.module.css';

/* Design v3 (design/app/fastpay-app.pen): Inicio EV2df, Buscar vz2My. */

const CATEGORY_LABELS: Record<BusinessCategory, string> = {
  COMIDA: 'Comida', MERCADO: 'Mercado', FARMACIA: 'Farmacia', ROPA: 'Ropa',
  TECNOLOGIA: 'Tecnología', ELECTRODOMESTICOS: 'Electrodomésticos', HOGAR: 'Hogar', BELLEZA: 'Belleza', OTROS: 'Otros',
};

type View = 'inicio' | 'buscar' | 'vivo';
type ResultKind = 'todo' | 'tiendas' | 'productos';

const money = formatMoney;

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

function Icon({ name, className = s.icon }: { name: IconName; className?: string }) {
  return <FpIcon name={name} className={className} />;
}

function Fact({ icon, children }: { icon: IconName; children: ReactNode }) {
  return <span className={s.fact}><Icon name={icon} className={s.factIcon} />{children}</span>;
}

/** "Mr. Pollo" → "MP", "Boutique Lisbeth" → "BL", "Fénix" → "FE". */
function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0]?.slice(0, 2) ?? '').toUpperCase();
}

function StoreMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
  return logoUrl ? <img src={logoUrl} alt="" width={56} height={56} className={s.logo} /> : <span aria-hidden="true" className={`${s.logo} ${s.logoText}`}>{initials(name)}</span>;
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
          {f.open && !f.delivery && f.takeaway && <Fact icon="store">Retiro en la tienda</Fact>}
          {f.open && !f.delivery && <Fact icon="wallet">{f.cash ? 'QR o efectivo' : 'Pago QR'}</Fact>}
        </span>
      </span>
    </a>
  );
}

export default function StoreDirectory() {
  const [view, setView] = useState<View>('inicio');
  const [stores, setStores] = useState<MarketplaceStore[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [storesAttempt, setStoresAttempt] = useState(0);
  const [kind, setKind] = useState<ResultKind>('todo');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MarketplaceSearch | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    getMarketplaceStores(controller.signal)
      .then((r) => { setStores(r.stores); setLoadError(false); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [storesAttempt]);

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
  const live = stores?.filter((st) => st.liveNow) ?? [];
  const showingSearch = term.length >= 2;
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

  const nav = (
    <nav className={s.nav} aria-label="Navegación principal">
      {([['inicio', 'Inicio', 'home'], ['buscar', 'Buscar', 'search'], ['vivo', 'En vivo', 'live']] as const).map(([v, label, icon]) => (
        <button key={v} type="button" className={s.navBtn} aria-current={view === v ? 'page' : undefined} onClick={() => go(v)}>
          <Icon name={icon} className={s.navIcon} />
          {label}
        </button>
      ))}
    </nav>
  );

  // M1: the home is the marketplace (design/marketplace); the other tabs keep the app layout.
  if (view === 'inicio') {
    return (
      <div className={s.marketShell}>
        <MarketplaceHome
          stores={stores}
          loadError={loadError}
          onRetry={() => { setLoadError(false); setStoresAttempt((n) => n + 1); }}
        />
        {nav}
      </div>
    );
  }

  return (
    <div className={s.app}>
      <div className={s.wrap}>
        {searching_ ? (
          <header className={s.top}>
            <h1 className={s.title}>Buscar</h1>
            {searchField}
          </header>
        ) : (
          <header className={s.top}>
            <h1 className={s.title}>En vivo ahora</h1>
          </header>
        )}

        {searching_ ? (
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
                              <a className={s.row} href={resultHref(undefined, st.code, st.branchCode)}>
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
                          <a className={s.row} href={resultHref(byCode.get(p.tenantCode), p.tenantCode, p.branchCode, p.productId)}>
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

          </>
        )}
      </div>

      {nav}
    </div>
  );
}
