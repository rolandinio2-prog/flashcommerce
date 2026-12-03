'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  getMarketplaceStores,
  searchMarketplace,
  type BusinessCategory,
  type MarketplaceSearch,
  type MarketplaceStore,
} from '../../../lib/flash-api';

const CATEGORY_LABELS: Record<BusinessCategory, string> = {
  COMIDA: 'Comida',
  MERCADO: 'Mercado',
  FARMACIA: 'Farmacia',
  ROPA: 'Ropa',
  TECNOLOGIA: 'Tecnología',
  HOGAR: 'Hogar',
  BELLEZA: 'Belleza',
  OTROS: 'Otros',
};

const money = (value: number, currency: string) =>
  `${currency === 'BOB' ? 'Bs' : currency} ${value.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Where a store opens: its only branch's catalog, or the branch picker. */
function storeHref(store: MarketplaceStore) {
  const open = store.branches.filter((b) => b.open);
  const only = (open.length ? open : store.branches).length === 1 ? (open[0] ?? store.branches[0]) : null;
  return only
    ? `/menu/${encodeURIComponent(store.code)}/${encodeURIComponent(only.code)}`
    : `/menu/${encodeURIComponent(store.code)}`;
}

function StoreMark({ name, logoUrl, size = 56 }: { name: string; logoUrl: string | null; size?: number }) {
  return logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
    <img src={logoUrl} alt="" width={size} height={size} className="shrink-0 rounded-2xl border border-zinc-200 bg-white object-contain" style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden="true" className="grid shrink-0 place-items-center rounded-2xl bg-zinc-950 font-black text-white" style={{ width: size, height: size, fontSize: size / 2.6 }}>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function StoreCard({ store }: { store: MarketplaceStore }) {
  const open = store.branches.some((b) => b.open);
  const delivery = store.branches.some((b) => b.delivery);
  const takeaway = store.branches.some((b) => b.takeaway);
  const cash = store.branches.some((b) => b.cashOnDelivery);
  return (
    <a href={storeHref(store)} className="flex gap-4 rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm transition hover:border-zinc-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-950">
      <StoreMark name={store.name} logoUrl={store.logoUrl} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="truncate text-lg font-black text-zinc-950">{store.name}</h3>
          {store.liveNow && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-black text-white">EN VIVO</span>}
        </div>
        <p className="text-sm text-zinc-500">
          {CATEGORY_LABELS[store.category]}
          {store.branches.length > 1 ? ` · ${store.branches.length} sucursales` : ''}
        </p>
        <ul className="mt-2 flex flex-wrap gap-1.5 text-xs font-semibold" aria-label="Servicios">
          <li className={`rounded-full px-2.5 py-1 ${open ? 'bg-emerald-100 text-emerald-900' : 'bg-zinc-200 text-zinc-700'}`}>{open ? 'Abierto' : 'Cerrado por ahora'}</li>
          {open && delivery && <li className="rounded-full bg-zinc-100 px-2.5 py-1 text-zinc-800">Delivery</li>}
          {open && takeaway && <li className="rounded-full bg-zinc-100 px-2.5 py-1 text-zinc-800">Retiro</li>}
          {open && cash && <li className="rounded-full bg-zinc-100 px-2.5 py-1 text-zinc-800">Efectivo al recibir</li>}
        </ul>
      </div>
    </a>
  );
}

export default function StoreDirectory() {
  const [stores, setStores] = useState<MarketplaceStore[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [category, setCategory] = useState<BusinessCategory | 'TODAS'>('TODAS');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MarketplaceSearch | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    getMarketplaceStores(controller.signal)
      .then((r) => setStores(r.stores))
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, []);

  // Search across stores, after a short pause in typing.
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

  const categories = useMemo(
    () => (Object.keys(CATEGORY_LABELS) as BusinessCategory[]).filter((c) => stores?.some((s) => s.category === c)),
    [stores],
  );
  const live = stores?.filter((s) => s.liveNow) ?? [];
  const visible = stores?.filter((s) => category === 'TODAS' || s.category === category) ?? [];
  const showingSearch = term.length >= 2;

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 pb-16 pt-6 sm:px-6">
      <header className="mb-5">
        <p className="text-sm font-black italic tracking-tight text-zinc-950">
          Fast<span className="text-red-600">Pay</span>
        </p>
        <h1 className="mt-1 text-3xl font-black tracking-tight text-zinc-950">¿Qué quieres pedir hoy?</h1>
      </header>

      <label htmlFor="store-search" className="sr-only">Buscar tiendas y productos</label>
      <input
        id="store-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar pollo, zapatillas, una tienda…"
        autoComplete="off"
        className="w-full rounded-2xl border border-zinc-300 bg-white px-4 py-3.5 text-base outline-none focus:border-zinc-950"
      />

      {showingSearch ? (
        <section className="mt-6 space-y-6" aria-live="polite" aria-busy={searching}>
          {searchError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{searchError}</p>}
          {searching && !results && <p className="text-sm text-zinc-500">Buscando…</p>}
          {results && results.query === term && (
            <>
              {results.stores.length > 0 && (
                <div>
                  <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-zinc-500">Tiendas</h2>
                  <ul className="space-y-2">
                    {results.stores.map((s) => (
                      <li key={s.code}>
                        <a href={`/menu/${encodeURIComponent(s.code)}/${encodeURIComponent(s.branchCode)}`} className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-3 hover:border-zinc-400">
                          <StoreMark name={s.name} logoUrl={s.logoUrl} size={40} />
                          <span className="font-bold text-zinc-950">{s.name}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {results.products.length > 0 && (
                <div>
                  <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-zinc-500">Productos</h2>
                  <ul className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
                    {results.products.map((p) => (
                      <li key={`${p.tenantCode}-${p.branchCode}-${p.productId}`}>
                        <a href={`/menu/${encodeURIComponent(p.tenantCode)}/${encodeURIComponent(p.branchCode)}`} className="flex items-center gap-3 p-3 hover:bg-zinc-50">
                          {p.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- product photo served by the API
                            <img src={p.imageUrl} alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                          ) : (
                            <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-xl bg-zinc-100" />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-bold text-zinc-950">{p.name}</span>
                            <span className="block truncate text-sm text-zinc-500">{p.tenantName} · {p.branchName}</span>
                          </span>
                          <span className="shrink-0 font-bold tabular-nums text-zinc-950">{money(p.price, p.currency)}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {!results.stores.length && !results.products.length && (
                <p className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center text-zinc-600">
                  No encontramos “{results.query}”. Prueba con otra palabra.
                </p>
              )}
            </>
          )}
        </section>
      ) : (
        <>
          {live.length > 0 && (
            <section className="mt-6" aria-labelledby="live-now">
              <h2 id="live-now" className="mb-2 flex items-center gap-2 text-lg font-black text-zinc-950">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-red-600" /> En vivo ahora
              </h2>
              <ul className="flex snap-x gap-3 overflow-x-auto pb-2">
                {live.map((s) => {
                  const branch = s.branches.find((b) => b.liveNow) ?? s.branches[0];
                  return (
                    <li key={s.code} className="snap-start">
                      <a href={`/live/${encodeURIComponent(s.code)}/${encodeURIComponent(branch.code)}`} className="flex w-44 flex-col items-center gap-2 rounded-3xl bg-zinc-950 p-4 text-center text-white">
                        <StoreMark name={s.name} logoUrl={s.logoUrl} />
                        <span className="w-full truncate font-bold">{s.name}</span>
                        <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-black">Ver en vivo</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {categories.length > 1 && (
            <div className="mt-6 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Rubros">
              {(['TODAS', ...categories] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                  className={`shrink-0 rounded-full border px-4 py-2 text-sm font-bold ${category === c ? 'border-zinc-950 bg-zinc-950 text-white' : 'border-zinc-300 bg-white text-zinc-800'}`}
                >
                  {c === 'TODAS' ? 'Todas' : CATEGORY_LABELS[c]}
                </button>
              ))}
            </div>
          )}

          <section className="mt-6" aria-labelledby="all-stores">
            <h2 id="all-stores" className="mb-3 text-lg font-black text-zinc-950">Tiendas</h2>
            {loadError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">No pudimos cargar las tiendas. Revisa tu conexión y vuelve a intentarlo.</p>}
            {!stores && !loadError && <p className="text-sm text-zinc-500" role="status">Cargando tiendas…</p>}
            {stores && !visible.length && <p className="text-zinc-600">Todavía no hay tiendas en este rubro.</p>}
            <ul className="grid gap-3 sm:grid-cols-2">
              {visible.map((s) => <li key={s.code}><StoreCard store={s} /></li>)}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
