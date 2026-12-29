'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  browseMarketplace, getMarketplaceLive, getMarketplaceStores,
  type BusinessCategory, type MarketplaceLive, type MarketplaceSearch, type MarketplaceStore,
} from '../../../lib/flash-api';
import { formatMoney } from '../../../lib/money';
import { storePath } from '../../../lib/store-wording';
import { MarketBar, MarketFooter, MpIcon, RUBROS, SearchForm, StoreLogo, StoreRows, liveHref } from './marketplace-shared';
import s from './marketplace.module.css';

/* T6 «Buscar» (design/web/fastpay-web.pen: fEaAa computadora, qFCK0 celular, Q3cOd sin resultados). */

type Filter = 'live' | 'delivery' | 'pickup' | `price:${number}` | `sub:${string}`;
type Sort = 'relevance' | 'priceAsc' | 'priceDesc';

const PRICES = [
  { key: 0, label: 'Hasta Bs 100', min: 0, max: 100 },
  { key: 1, label: 'Bs 100 a Bs 250', min: 100, max: 250 },
  { key: 2, label: 'Más de Bs 250', min: 250, max: Infinity },
];
const SORTS: Record<Sort, string> = { relevance: 'Más relevantes', priceAsc: 'Menor precio', priceDesc: 'Mayor precio' };
const MAX_HITS = 3;

function filterLabel(f: Filter) {
  if (f === 'live') return 'En vivo';
  if (f === 'delivery') return 'Envío a domicilio';
  if (f === 'pickup') return 'Retiro en la tienda';
  if (f.startsWith('price:')) return PRICES[Number(f.slice(6))]?.label ?? '';
  return f.slice(4);
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const watchingText = (n: number) => (n > 0 ? `, ${count(n, 'persona mirando', 'personas mirando')}` : '');

/** «Precio» and «Categoría» on the computer: a small list that closes with Escape or a click outside. */
function FilterMenu({ title, options, filters, toggle }: { title: string; options: Filter[]; filters: Filter[]; toggle: (f: Filter) => void }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false; };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  const chosen = options.filter((f) => filters.includes(f)).length;
  return (
    <details ref={box} className={s.filterMenu} onKeyDown={(e) => {
      if (e.key !== 'Escape' || !box.current?.open) return;
      box.current.open = false;
      box.current.querySelector('summary')?.focus();
    }}>
      <summary className={`${s.filterChip} ${chosen ? s.filterChipOn : ''}`}>{title}{chosen ? ` (${chosen})` : ''}<MpIcon name="chevron" className={s.menuArrow} /></summary>
      <fieldset className={s.menuPanel}>
        <legend className={s.sr}>{title}</legend>
        {options.map((f) => (
          <label key={f} className={s.filterOption}><input type="checkbox" checked={filters.includes(f)} onChange={() => toggle(f)} />{filterLabel(f)}</label>
        ))}
      </fieldset>
    </details>
  );
}

export default function MarketplaceBrowse({ query, rubro }: { query: string; rubro: BusinessCategory | null }) {
  const tooShort = !rubro && query.length < 2;
  const [results, setResults] = useState<MarketplaceSearch | null>(null);
  const [stores, setStores] = useState<MarketplaceStore[]>([]);
  const [feed, setFeed] = useState<MarketplaceLive | null>(null);
  const [fetchError, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const error = tooShort ? 'Escribe al menos 2 letras para buscar en todas las tiendas.' : fetchError;
  const [filters, setFilters] = useState<Filter[]>([]);
  const [sort, setSort] = useState<Sort>('relevance');
  const sheet = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    if (tooShort) return () => controller.abort();
    browseMarketplace({ q: query || undefined, rubro }, controller.signal)
      .then(setResults)
      .catch(() => { if (!controller.signal.aborted) setError('No pudimos buscar ahora. Revisa tu conexión y vuelve a intentarlo.'); });
    getMarketplaceStores(controller.signal).then((r) => setStores(r.stores)).catch(() => {});
    getMarketplaceLive(controller.signal).then(setFeed).catch(() => {});
    return () => controller.abort();
  }, [query, rubro, tooShort, attempt]);

  const byCode = useMemo(() => new Map(stores.map((st) => [st.code, st])), [stores]);
  const categories = useMemo(
    () => [...new Set((results?.products ?? []).map((p) => p.categoryName).filter((n): n is string => Boolean(n)))].sort((a, b) => a.localeCompare(b, 'es')).slice(0, 8),
    [results],
  );

  const products = useMemo(() => {
    const has = (f: Filter) => filters.includes(f);
    const prices = filters.filter((f) => f.startsWith('price:')).map((f) => PRICES[Number(f.slice(6))]);
    const subs = filters.filter((f) => f.startsWith('sub:')).map((f) => f.slice(4));
    const list = (results?.products ?? []).filter((p) => {
      const branch = byCode.get(p.tenantCode)?.branches.find((b) => b.code === p.branchCode);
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

  /* Stores whose name matches, and those on air whose live title or products match. In a rubro without a term, only the ones on air. */
  const hits = useMemo(() => {
    if (!results) return [];
    const term = plain(query);
    const live = (feed?.lives ?? []).filter((l) => {
      if (rubro && byCode.get(l.store.code)?.category !== rubro) return false;
      return results.products.some((p) => p.tenantCode === l.store.code) || results.stores.some((x) => x.code === l.store.code) || (term.length > 1 && plain(l.title).includes(term));
    });
    const onAir = live.map((l) => ({ code: l.store.code, name: l.store.name, branchCode: l.store.branchCode, logoUrl: l.store.logoUrl, live: l as typeof l | null }));
    const named = query ? results.stores.filter((x) => !live.some((l) => l.store.code === x.code)).map((x) => ({ ...x, live: null })) : [];
    return [...onAir, ...named].slice(0, MAX_HITS);
  }, [results, feed, byCode, query, rubro]);

  const found = results?.products.length ?? 0;
  const nothing = Boolean(results && !found && !hits.length);
  const storeCount = new Set(products.map((p) => p.tenantCode)).size;
  const title = nothing && query ? `No encontramos «${query}»` : rubro ? RUBROS[rubro].label : `Resultados para «${query}»`;
  const summary = !results ? '' : nothing
    ? (query ? 'Revisa cómo está escrito o prueba con una palabra más corta.' : 'Todavía no hay productos en este rubro.')
    : found ? `${count(products.length, 'producto', 'productos')} de ${count(storeCount, 'tienda', 'tiendas')}${rubro && query ? ` para «${query}»` : ''}`
      : count(hits.length, 'tienda', 'tiendas');
  const rubros = (Object.keys(RUBROS) as BusinessCategory[]).filter((c) => c !== rubro && stores.some((st) => st.category === c));
  const toggle = (f: Filter) => setFilters((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));

  const quick: Filter[] = ['delivery', 'pickup', 'live'];
  const priceOptions = PRICES.map((p) => `price:${p.key}` as Filter);
  const categoryOptions = categories.length > 1 ? categories.map((n) => `sub:${n}` as Filter) : [];
  const groups = [
    { title: 'Entrega', options: ['delivery', 'pickup'] as Filter[] },
    { title: 'Cómo comprar', options: ['live'] as Filter[] },
    { title: 'Precio', options: priceOptions },
    ...(categoryOptions.length ? [{ title: 'Categoría', options: categoryOptions }] : []),
  ];

  const sortField = (short: boolean) => (
    <label className={s.sortField}>
      <span className={s.sr}>Ordenar</span>
      <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
        {(Object.keys(SORTS) as Sort[]).map((k) => <option key={k} value={k}>{short ? SORTS[k] : `Ordenar: ${SORTS[k]}`}</option>)}
      </select>
    </label>
  );

  return (
    <div className={s.page}>
      <MarketBar back="/tiendas" search={<SearchForm defaultValue={query} />} />

      <main className={`${s.content} ${s.browse}`}>
        <header className={s.browseHead}>
          <h1 className={s.browseTitle}>{title}</h1>
          <p className={s.sectionText} role="status">{error ? '' : summary || 'Buscando…'}</p>
        </header>

        {error && (
          <div role="alert" className={s.error}>
            <p>{error}</p>
            {fetchError && !tooShort && <button type="button" className={s.retry} onClick={() => { setError(''); setAttempt((n) => n + 1); }}>Reintentar</button>}
          </div>
        )}

        {hits.length > 0 && (
          <ul className={s.hits} aria-label="Tiendas encontradas">
            {hits.map((h) => (
              <li key={h.code} className={s.hit}>
                <a className={s.hitStore} href={storePath(byCode.get(h.code)?.category, h.code, h.branchCode)}>
                  <StoreLogo name={h.name} logoUrl={h.logoUrl} color={byCode.get(h.code)?.brandColor} size={52} />
                  <span className={s.hitText}>
                    <span className={s.hitName}>{h.name}</span>
                    {h.live
                      ? <span className={s.hitLive}><span className={s.tagLive}>En vivo</span><span className={s.hitTitle}>{h.live.title}{watchingText(h.live.viewers)}</span></span>
                      : byCode.has(h.code) && <span className={s.storeRubro}>{RUBROS[byCode.get(h.code)!.category].label}</span>}
                  </span>
                  <span className={`${s.hitSee} ${h.live ? s.hitSeeWide : ''}`}>Ver la tienda</span>
                </a>
                {h.live && <a className={s.hitEnter} href={liveHref(h.code, h.branchCode)}>Entrar<span className={s.hitEnterMore}> al vivo</span><span className={s.sr}> de {h.name}</span></a>}
              </li>
            ))}
          </ul>
        )}

        {found > 0 && (
          <>
            <div className={s.mobileFilters}>
              <button type="button" className={`${s.filterButton} ${filters.length ? s.filterChipOn : ''}`} onClick={() => sheet.current?.showModal()}>
                Filtros{filters.length ? ` (${filters.length})` : ''}
              </button>
              {sortField(true)}
            </div>
            <div className={s.filterBar} role="group" aria-label="Filtros">
              {quick.map((f) => {
                const on = filters.includes(f);
                return <button key={f} type="button" aria-pressed={on} className={`${s.filterChip} ${on ? s.filterChipOn : ''}`} onClick={() => toggle(f)}>{filterLabel(f)}{on && <MpIcon name="close" className={s.chipClose} />}</button>;
              })}
              <FilterMenu title="Precio" options={priceOptions} filters={filters} toggle={toggle} />
              {categoryOptions.length > 0 && <FilterMenu title="Categoría" options={categoryOptions} filters={filters} toggle={toggle} />}
              {sortField(false)}
            </div>
            {!products.length && (
              <div className={s.empty}>
                <p>Ningún producto cumple estos filtros.</p>
                <button type="button" className={s.emptyAction} onClick={() => setFilters([])}>Quitar filtros</button>
              </div>
            )}
            <ul className={s.productGrid}>
              {products.map((p) => {
                const st = byCode.get(p.tenantCode);
                const branch = st?.branches.find((b) => b.code === p.branchCode);
                return (
                  <li key={`${p.tenantCode}-${p.branchCode}-${p.productId}`}>
                    <a className={s.product} href={`${storePath(st?.category, p.tenantCode, p.branchCode)}?producto=${encodeURIComponent(p.productId)}`}>
                      <span className={s.productPhoto} style={p.imageUrl ? { backgroundImage: `url(${p.imageUrl})` } : undefined}>
                        {!p.imageUrl && <MpIcon name="bag" className={s.productPlaceholder} />}
                      </span>
                      <span className={s.productBody}>
                        <span className={s.productName}>{p.name}</span>
                        <span className={s.productStore}>{p.tenantName}</span>
                        <span className={s.productPrice}>{p.priceFrom ? 'Desde ' : ''}{formatMoney(p.price, p.currency)}</span>
                        {branch?.delivery && branch.deliveryFeeFrom != null && (
                          <span className={s.productDelivery}>{branch.deliveryFeeFrom === 0 ? 'Envío gratis' : `Envío desde ${formatMoney(branch.deliveryFeeFrom)}`}</span>
                        )}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {nothing && (
          <div className={s.wayOut}>
            {rubros.length > 0 && (
              <section aria-labelledby="by-rubro">
                <h2 id="by-rubro" className={s.pageSectionTitle}>Busca por rubro</h2>
                <ul className={s.rowList}>
                  {rubros.map((c) => (
                    <li key={c}><a className={s.rowLink} href={`/tiendas/buscar?rubro=${RUBROS[c].slug}`}><MpIcon name={RUBROS[c].icon} className={s.rowIcon} />{RUBROS[c].label}<MpIcon name="chevron" className={s.rowArrow} /></a></li>
                  ))}
                </ul>
              </section>
            )}
            <StoreRows title="Tiendas en FastPay" stores={stores} />
          </div>
        )}
      </main>

      <MarketFooter />

      <dialog ref={sheet} className={s.sheet} aria-labelledby="sheet-title">
        <div className={s.sheetHead}>
          <h2 id="sheet-title" className={s.sectionTitle}>Filtros</h2>
          <button type="button" className={s.iconButton} aria-label="Cerrar filtros" onClick={() => sheet.current?.close()}><MpIcon name="close" /></button>
        </div>
        <div className={s.sheetBody}>
          {groups.map((g) => (
            <fieldset key={g.title} className={s.filterGroup}>
              <legend className={s.filterTitle}>{g.title}</legend>
              {g.options.map((f) => (
                <label key={f} className={s.filterOption}><input type="checkbox" checked={filters.includes(f)} onChange={() => toggle(f)} />{filterLabel(f)}</label>
              ))}
            </fieldset>
          ))}
        </div>
        <button type="button" className={s.sheetApply} onClick={() => sheet.current?.close()}>
          Ver {count(products.length, 'producto', 'productos')}
        </button>
      </dialog>
    </div>
  );
}
