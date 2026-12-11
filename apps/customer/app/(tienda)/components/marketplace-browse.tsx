'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  browseMarketplace, getMarketplaceLive, getMarketplaceStores,
  type BusinessCategory, type MarketplaceLive, type MarketplaceSearch, type MarketplaceStore,
} from '../../../lib/flash-api';
import { formatMoney } from '../../../lib/money';
import { storePath } from '../../../lib/store-wording';
import { MarketBar, MarketFooter, MpIcon, RUBROS, StoreLogo, liveHref } from './marketplace-shared';
import s from './marketplace.module.css';

/* M2 «Rubro y búsqueda» (design/marketplace/fastpay-marketplace.pen: IPtaa computadora, Z95o5L celular). */

type Filter = 'live' | 'delivery' | 'pickup' | `price:${number}` | `sub:${string}`;
type Sort = 'relevance' | 'priceAsc' | 'priceDesc';

const PRICES = [
  { key: 0, label: 'Hasta Bs 100', min: 0, max: 100 },
  { key: 1, label: 'Bs 100 a Bs 250', min: 100, max: 250 },
  { key: 2, label: 'Más de Bs 250', min: 250, max: Infinity },
];
const SORTS: Record<Sort, string> = { relevance: 'Más relevantes', priceAsc: 'Menor precio', priceDesc: 'Mayor precio' };

function filterLabel(f: Filter) {
  if (f === 'live') return 'En vivo ahora';
  if (f === 'delivery') return 'Delivery a domicilio';
  if (f === 'pickup') return 'Recojo en tienda';
  if (f.startsWith('price:')) return PRICES[Number(f.slice(6))]?.label ?? '';
  return f.slice(4);
}

export default function MarketplaceBrowse({ query, rubro }: { query: string; rubro: BusinessCategory | null }) {
  const tooShort = !rubro && query.length < 2;
  const [results, setResults] = useState<MarketplaceSearch | null>(null);
  const [stores, setStores] = useState<MarketplaceStore[]>([]);
  const [feed, setFeed] = useState<MarketplaceLive | null>(null);
  const [fetchError, setError] = useState('');
  const error = tooShort ? 'Escribe al menos 2 letras para buscar en todas las tiendas.' : fetchError;
  const [filters, setFilters] = useState<Filter[]>([]);
  const [sort, setSort] = useState<Sort>('relevance');
  const sheet = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    if (tooShort) return () => controller.abort();
    browseMarketplace({ q: query || undefined, rubro }, controller.signal)
      .then(setResults)
      .catch(() => { if (!controller.signal.aborted) setError('No pudimos buscar ahora. Intenta de nuevo.'); });
    getMarketplaceStores(controller.signal).then((r) => setStores(r.stores)).catch(() => {});
    getMarketplaceLive(controller.signal).then(setFeed).catch(() => {});
    return () => controller.abort();
  }, [query, rubro, tooShort]);

  const byCode = useMemo(() => new Map(stores.map((st) => [st.code, st])), [stores]);
  const subrubros = useMemo(
    () => [...new Set((results?.products ?? []).map((p) => p.categoryName).filter((n): n is string => Boolean(n)))].sort((a, b) => a.localeCompare(b, 'es')).slice(0, 8),
    [results],
  );

  const products = useMemo(() => {
    const has = (f: Filter) => filters.includes(f);
    const prices = filters.filter((f) => f.startsWith('price:')).map((f) => PRICES[Number(f.slice(6))]);
    const subs = filters.filter((f) => f.startsWith('sub:')).map((f) => f.slice(4));
    const list = (results?.products ?? []).filter((p) => {
      const st = byCode.get(p.tenantCode);
      const branch = st?.branches.find((b) => b.code === p.branchCode);
      if (has('live') && !branch?.liveNow) return false;
      if (has('delivery') && !branch?.delivery) return false;
      if (has('pickup') && !branch?.takeaway) return false;
      if (prices.length && !prices.some((r) => p.price >= r.min && p.price < r.max)) return false;
      if (subs.length && !subs.includes(p.categoryName ?? '')) return false;
      return true;
    });
    if (sort === 'priceAsc') return [...list].sort((a, b) => a.price - b.price);
    if (sort === 'priceDesc') return [...list].sort((a, b) => b.price - a.price);
    return list;
  }, [results, filters, sort, byCode]);

  const storeCount = new Set(products.map((p) => p.tenantCode)).size;
  const live = feed?.lives.find((l) => {
    const st = byCode.get(l.store.code);
    return st && (!rubro || st.category === rubro) && (!results || results.products.some((p) => p.tenantCode === l.store.code) || results.stores.some((x) => x.code === l.store.code));
  });
  const title = rubro ? RUBROS[rubro].label : `Resultados para «${query}»`;
  const toggle = (f: Filter) => setFilters((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));

  const groups: { title: string; options: Filter[] }[] = [
    { title: 'Cómo comprar', options: ['live'] },
    { title: 'Entrega', options: ['delivery', 'pickup'] },
    { title: 'Precio', options: PRICES.map((p) => `price:${p.key}` as Filter) },
    ...(subrubros.length > 1 ? [{ title: 'Subrubro', options: subrubros.map((n) => `sub:${n}` as Filter) }] : []),
  ];

  const filterGroups = groups.map((g) => (
    <fieldset key={g.title} className={s.filterGroup}>
      <legend className={s.filterTitle}>{g.title}</legend>
      {g.options.map((f) => (
        <label key={f} className={s.filterOption}>
          <input type="checkbox" checked={filters.includes(f)} onChange={() => toggle(f)} />
          {filterLabel(f)}
        </label>
      ))}
    </fieldset>
  ));

  const searchBox = (
    <form action="/tiendas/buscar" method="get" role="search" className={s.barSearch}>
      <label className={s.searchField}>
        <MpIcon name="search" />
        <span className={s.sr}>Buscar productos, tiendas o vivos</span>
        <input type="search" name="q" defaultValue={query} minLength={2} maxLength={60} required placeholder="Busca productos, tiendas o vivos" autoComplete="off" />
      </label>
    </form>
  );

  return (
    <div className={s.page}>
      <MarketBar back="/tiendas" search={searchBox} />

      <div className={s.content}>
        <header className={s.browseHead}>
          <nav aria-label="Ruta" className={s.crumbs}><a href="/tiendas">Inicio</a><span aria-hidden="true">/</span><span>{rubro ? RUBROS[rubro].label : 'Buscar'}</span></nav>
          <h1 className={s.browseTitle}>{title}</h1>
          {results && (
            <p className={s.sectionText} aria-live="polite">
              {products.length === 1 ? '1 producto' : `${products.length} productos`} de {storeCount === 1 ? '1 tienda' : `${storeCount} tiendas`}
              {rubro && query ? ` para «${query}»` : ''}
            </p>
          )}
        </header>

        <div className={s.mobileFilters}>
          <button type="button" className={s.filterButton} onClick={() => sheet.current?.showModal()}>
            Filtros{filters.length ? ` (${filters.length})` : ''}
          </button>
          <label className={s.sortField}>
            <span className={s.sr}>Ordenar</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              {(Object.keys(SORTS) as Sort[]).map((k) => <option key={k} value={k}>Ordenar: {SORTS[k]}</option>)}
            </select>
          </label>
        </div>

        {live && (
          <a className={s.liveBand} href={liveHref(live.store.code, live.store.branchCode)}>
            {live.thumbnailUrl
              // eslint-disable-next-line @next/next/no-img-element -- YouTube still frame
              ? <img src={live.thumbnailUrl} alt="" className={s.liveThumb} />
              : <StoreLogo name={live.store.name} logoUrl={live.store.logoUrl} color={live.store.brandColor} size={56} />}
            <span className={s.liveText}>
              <span className={s.tagLive}>En vivo</span>
              <span className={s.liveTitle}>{live.store.name}: {live.title}</span>
              {live.viewers > 0 && <span className={s.liveData}>{live.viewers === 1 ? '1 persona mirando' : `${live.viewers} personas mirando`}</span>}
            </span>
            <span className={s.liveButton}>Entrar al vivo</span>
          </a>
        )}

        <div className={s.browseBody}>
          <aside className={s.filters} aria-label="Filtros">{filterGroups}</aside>

          <section className={s.results} aria-busy={!results && !error}>
            <div className={s.resultsBar}>
              <ul className={s.activeFilters} aria-label="Filtros elegidos">
                {filters.map((f) => (
                  <li key={f}>
                    <button type="button" className={s.activeChip} onClick={() => toggle(f)} aria-label={`Quitar filtro ${filterLabel(f)}`}>
                      {filterLabel(f)}<MpIcon name="close" className={s.tagIcon} />
                    </button>
                  </li>
                ))}
              </ul>
              <label className={`${s.sortField} ${s.desktopOnly}`}>
                <span className={s.sr}>Ordenar</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  {(Object.keys(SORTS) as Sort[]).map((k) => <option key={k} value={k}>Ordenar: {SORTS[k]}</option>)}
                </select>
              </label>
            </div>

            {error && <p role="alert" className={s.error}>{error}</p>}
            {!results && !error && <p className={s.sectionText} role="status">Buscando…</p>}
            {results && !products.length && (
              <div className={s.empty}>
                <p>{filters.length ? 'Ningún producto cumple estos filtros.' : rubro ? 'Todavía no hay productos en este rubro.' : `No encontramos «${query}». Prueba con otra palabra.`}</p>
                {filters.length > 0 && <button type="button" className={s.emptyAction} onClick={() => setFilters([])}>Quitar filtros</button>}
              </div>
            )}
            <ul className={s.productGrid}>
              {products.map((p) => {
                const st = byCode.get(p.tenantCode);
                const branch = st?.branches.find((b) => b.code === p.branchCode);
                return (
                  <li key={`${p.tenantCode}-${p.branchCode}-${p.productId}`}>
                    <a className={s.product} href={storePath(st?.category, p.tenantCode, p.branchCode)}>
                      <span className={s.productPhoto} style={p.imageUrl ? { backgroundImage: `url(${p.imageUrl})` } : undefined}>
                        {!p.imageUrl && <MpIcon name="bag" className={s.productPlaceholder} />}
                      </span>
                      <span className={s.productBody}>
                        <span className={s.productStore}>{p.tenantName}</span>
                        <span className={s.productName}>{p.name}</span>
                        <span className={s.productPrice}>{formatMoney(p.price, p.currency)}</span>
                        {branch?.delivery && branch.deliveryFeeFrom != null && (
                          <span className={s.productDelivery}>{branch.deliveryFeeFrom === 0 ? 'Delivery gratis' : `Delivery desde ${formatMoney(branch.deliveryFeeFrom)}`}</span>
                        )}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>

      <MarketFooter />

      <dialog ref={sheet} className={s.sheet} aria-labelledby="sheet-title">
        <div className={s.sheetHead}>
          <h2 id="sheet-title" className={s.sectionTitle}>Filtros</h2>
          <button type="button" className={s.iconButton} aria-label="Cerrar filtros" onClick={() => sheet.current?.close()}><MpIcon name="close" /></button>
        </div>
        <div className={s.sheetBody}>{filterGroups}</div>
        <button type="button" className={s.sheetApply} onClick={() => sheet.current?.close()}>
          Ver {products.length === 1 ? '1 producto' : `${products.length} productos`}
        </button>
      </dialog>
    </div>
  );
}
