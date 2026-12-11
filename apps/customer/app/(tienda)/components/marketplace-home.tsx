'use client';

import { useEffect, useState, type ReactNode } from 'react';

import { getMarketplaceLive, type BusinessCategory, type MarketplaceLive, type MarketplaceStore } from '../../../lib/flash-api';
import { formatMoney } from '../../../lib/money';
import {
  Countdown, MarketBar, MarketFooter, MpIcon, RUBROS, SELL_URL, StoreLogo, liveHref, storeHref,
} from './marketplace-shared';
import s from './marketplace.module.css';

/* M1 «Marketplace, inicio» (design/marketplace/fastpay-marketplace.pen: s8VQM computadora, Xt6TO celular). */

function SearchForm({ big }: { big?: boolean }) {
  return (
    <form action="/tiendas/buscar" method="get" role="search" className={big ? s.heroSearch : s.barSearch}>
      <label className={s.searchField}>
        <MpIcon name="search" />
        <span className={s.sr}>Buscar productos, tiendas o vivos</span>
        <input type="search" name="q" minLength={2} maxLength={60} required placeholder={big ? '¿Qué estás buscando hoy?' : 'Busca productos, tiendas o vivos'} autoComplete="off" />
      </label>
      {big && <button type="submit" className={s.searchButton}>Buscar</button>}
    </form>
  );
}

function storeStatus(store: MarketplaceStore) {
  if (store.liveNow) return { label: 'En vivo ahora', tone: s.statusLive };
  if (store.branches.some((b) => b.open)) return { label: 'Abierto', tone: s.statusOpen };
  return { label: 'Cerrado por ahora', tone: s.statusClosed };
}

export default function MarketplaceHome({ stores, loadError, currentOrder }: {
  stores: MarketplaceStore[] | null;
  loadError: boolean;
  currentOrder?: ReactNode;
}) {
  const [feed, setFeed] = useState<MarketplaceLive | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => getMarketplaceLive(controller.signal).then(setFeed).catch(() => { /* the home still works without the feed */ });
    load();
    const t = window.setInterval(load, 60_000);
    return () => { controller.abort(); window.clearInterval(t); };
  }, []);

  const lives = feed?.lives ?? [];
  const auctions = feed?.auctions ?? [];
  const liveStores = new Set(lives.map((l) => l.store.code)).size;
  const categories = (Object.keys(RUBROS) as BusinessCategory[]).filter((c) => stores?.some((st) => st.category === c));
  const covers = (stores ?? []).filter((st) => st.coverUrl).slice(0, 3);

  return (
    <div className={s.page}>
      <MarketBar search={<SearchForm />} />

      {categories.length > 1 && (
        <nav className={s.mobileChips} aria-label="Rubros">
          {categories.map((c) => (
            <a key={c} className={s.chip} href={`/tiendas/buscar?rubro=${RUBROS[c].slug}`}>{RUBROS[c].label}</a>
          ))}
        </nav>
      )}

      <section className={s.hero} aria-labelledby="hero-title">
        <div className={`${s.heroMain} ${covers.length ? '' : s.heroSolo}`}>
          {liveStores > 0 && <p className={s.heroChip}>{liveStores === 1 ? '1 tienda en vivo ahora' : `${liveStores} tiendas en vivo ahora`}</p>}
          <h1 id="hero-title" className={s.heroTitle}>Compra en vivo en las tiendas de Santa Cruz</h1>
          <p className={s.heroText}>Mira el vivo, puja en la subasta y paga con QR. Te lo llevamos a la puerta.</p>
          <SearchForm big />
        </div>
        {covers.length > 0 && (
          <div className={s.collage} aria-hidden="true">
            {covers.map((st) => (
              <a key={st.code} href={storeHref(st)} tabIndex={-1} className={s.collageTile} style={{ backgroundImage: `url(${st.coverUrl})` }}>
                <span className={s.collageCaption}>{st.name}</span>
              </a>
            ))}
          </div>
        )}
      </section>

      <div className={s.content}>
        {currentOrder}

        {(lives.length > 0 || auctions.length > 0) && (
          <section className={`${s.section} ${s.liveSection}`} aria-labelledby="live-title">
            <div className={s.sectionHead}>
              <div>
                <h2 id="live-title" className={s.sectionTitle}>En vivo y subastas</h2>
                <p className={s.sectionText}>Entra al vivo, pide con «Lo quiero» o puja antes de que termine el tiempo.</p>
              </div>
            </div>
            <ul className={s.reels}>
              {lives.map((l) => (
                <li key={l.id}>
                  <a className={s.reel} href={liveHref(l.store.code, l.store.branchCode)} style={l.thumbnailUrl ? { backgroundImage: `url(${l.thumbnailUrl})` } : undefined}>
                    <span className={s.tagLive}>En vivo</span>
                    <span className={s.reelFoot}>
                      <span className={s.reelStore}>{l.store.name}</span>
                      <span className={s.reelTitle}>{l.title}</span>
                      {l.viewers > 0 && <span className={s.reelData}>{l.viewers === 1 ? '1 persona mirando' : `${l.viewers} personas mirando`}</span>}
                      <span className={s.reelButton}>Entrar al vivo</span>
                    </span>
                  </a>
                </li>
              ))}
              {auctions.map((a) => (
                <li key={a.id}>
                  <a className={s.reel} href={liveHref(a.store.code, a.store.branchCode)} style={a.imageUrl ? { backgroundImage: `url(${a.imageUrl})` } : undefined}>
                    <span className={s.tagAuction}><MpIcon name="gavel" className={s.tagIcon} />Subasta</span>
                    <span className={s.reelFoot}>
                      <span className={s.reelStore}>{a.store.name}</span>
                      <span className={s.reelTitle}>{a.productName}</span>
                      <span className={s.reelBid}>Puja actual {formatMoney(a.price)}, termina en <Countdown endsAt={a.endsAt} /></span>
                      <span className={`${s.reelButton} ${s.reelButtonBid}`}>Pujar</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section className={`${s.section} ${s.white}`} aria-labelledby="stores-title">
        <div className={s.content}>
          <div className={s.sectionHead}>
            <div>
              <h2 id="stores-title" className={s.sectionTitle}>Tiendas en FastPay</h2>
              <p className={s.sectionText}>Cada tienda tiene sus colores, sus promociones y su propio vivo.</p>
            </div>
          </div>
          {loadError && <p role="alert" className={s.error}>No pudimos cargar las tiendas. Revisa tu conexión y vuelve a intentarlo.</p>}
          {!stores && !loadError && <p className={s.sectionText} role="status">Cargando tiendas…</p>}
          {stores && !stores.length && <p className={s.empty}>Todavía no hay tiendas abiertas. Vuelve pronto.</p>}
          <ul className={s.storeRow}>
            {(stores ?? []).map((st) => {
              const status = storeStatus(st);
              return (
                <li key={st.code}>
                  <a className={s.storeCard} href={storeHref(st)}>
                    <span className={s.storeCover} style={st.coverUrl ? { backgroundImage: `url(${st.coverUrl})` } : { background: st.brandColor ?? 'var(--fondo)' }} />
                    <span className={s.storeBody}>
                      <span className={s.storeMark}>
                        <StoreLogo name={st.name} logoUrl={st.logoUrl} color={st.brandColor} />
                        <span className={s.storeText}>
                          <span className={s.storeName}>{st.name}</span>
                          <span className={s.storeRubro}>{RUBROS[st.category].label}</span>
                        </span>
                      </span>
                      <span className={`${s.status} ${status.tone}`}>{status.label}</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {categories.length > 0 && (
        <section className={s.section} aria-labelledby="rubros-title">
          <div className={s.content}>
            <h2 id="rubros-title" className={s.sectionTitle}>Explora por rubro</h2>
            <ul className={s.rubros}>
              {categories.map((c) => (
                <li key={c}>
                  <a className={s.rubro} href={`/tiendas/buscar?rubro=${RUBROS[c].slug}`}>
                    <span className={s.rubroIcon}><MpIcon name={RUBROS[c].icon} /></span>
                    <span className={s.rubroText}>
                      <span className={s.rubroName}>{RUBROS[c].label}</span>
                      <span className={s.rubroDetail}>{RUBROS[c].detail}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section id="vende" className={s.sellSection} aria-labelledby="sell-title">
        <div className={s.content}>
          <div className={s.sellBand}>
            <div className={s.sellLead}>
              <h2 id="sell-title" className={s.sellTitle}>Tu tienda, tus colores, tu vivo</h2>
              <a href={SELL_URL} className={s.sellCta}>Crear mi tienda</a>
            </div>
            <ul className={s.sellList}>
              <li><strong>Personaliza</strong>Colores, banner y promociones de tu marca.</li>
              <li><strong>Vende en vivo</strong>Transmite en YouTube o Facebook y recibe pedidos.</li>
              <li><strong>Subastas</strong>Publica una subasta con tiempo y puja mínima.</li>
              <li><strong>Cobra con QR</strong>El dinero llega a tu cuenta cada día.</li>
            </ul>
          </div>
        </div>
      </section>

      <MarketFooter />
    </div>
  );
}
