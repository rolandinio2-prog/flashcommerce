'use client';

import { useCallback, useEffect, useState } from 'react';

import { getMarketplaceLive, type BusinessCategory, type MarketplaceLive, type MarketplaceStore } from '../../../lib/flash-api';
import {
  AuctionReel, LiveReel, MarketBar, MarketFooter, MpIcon, RUBROS, SELL_URL, SearchForm, StoreCard, storeHref,
} from './marketplace-shared';
import { AUCTION_STEPS, HowItWorks, LIVE_STEPS, SELL_LIVE_URL } from './how-it-works';
import s from './marketplace.module.css';

/** The home shows the first lives and auctions; «Ver todos los vivos» has the rest. */
const REELS = 12;

/* M1 «Marketplace, inicio» (design/marketplace/fastpay-marketplace.pen: s8VQM computadora, Xt6TO celular),
   M4 vivos y subastas siempre visibles (B5FWv, cOZ86), M5 tiendas primero y «Así funciona» (IV4OL, dYrWD; sin vivos ni subastas UhTm5, NCS3s). */

export default function MarketplaceHome({ stores, loadError, onRetry }: {
  stores: MarketplaceStore[] | null;
  loadError: boolean;
  onRetry: () => void;
}) {
  const [feed, setFeed] = useState<MarketplaceLive | null>(null);
  const [feedDone, setFeedDone] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => getMarketplaceLive(controller.signal).then(setFeed).catch(() => { /* the home still works without the feed */ }).finally(() => { if (!controller.signal.aborted) setFeedDone(true); });
    load();
    const t = window.setInterval(load, 60_000);
    return () => { controller.abort(); window.clearInterval(t); };
  }, [attempt]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const lives = feed?.lives ?? [];
  const auctions = feed?.auctions ?? [];
  const liveStores = new Set(lives.map((l) => l.store.code)).size;
  const categories = (Object.keys(RUBROS) as BusinessCategory[]).filter((c) => stores?.some((st) => st.category === c));
  const covers = (stores ?? []).filter((st) => st.coverUrl).slice(0, 3);

  return (
    <div className={s.page}>
      <MarketBar search={<SearchForm />} />

      <nav className={s.mobileChips} aria-label="Accesos">
        <a className={`${s.chip} ${s.chipCurrent}`} href="/tiendas" aria-current="page">Todo</a>
        <a className={s.chip} href="/tiendas/vivos">En vivo</a>
        <a className={s.chip} href="/tiendas/vivos#auctions">Subastas</a>
        {categories.map((c) => (
          <a key={c} className={s.chip} href={`/tiendas/buscar?rubro=${RUBROS[c].slug}`}>{RUBROS[c].label}</a>
        ))}
      </nav>

      <main>
      <section className={s.hero} aria-labelledby="hero-title">
        <div className={`${s.heroMain} ${covers.length ? '' : s.heroSolo}`}>
          {liveStores > 0 && <p className={s.heroChip}>{liveStores === 1 ? '1 tienda en vivo ahora' : `${liveStores} tiendas en vivo ahora`}</p>}
          <h1 id="hero-title" className={s.heroTitle}>Compra en vivo en las tiendas de Santa Cruz</h1>
          <p className={`${s.heroText} ${s.onPhone}`}>Mira el vivo, puja y paga con QR.</p>
          <p className={`${s.heroText} ${s.onComputer}`}>Mira el vivo, puja en la subasta y paga con QR. Te lo llevamos a la puerta.</p>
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

      <section className={`${s.section} ${s.white}`} aria-labelledby="stores-title">
        <div className={s.content}>
          <div className={s.sectionHead}>
            <div>
              <h2 id="stores-title" className={s.sectionTitle}>Tiendas en FastPay</h2>
              <p className={s.sectionText}>Cada tienda tiene sus colores, sus promociones y su propio vivo.</p>
            </div>
            {stores && stores.length > 0 && <a href="/tiendas/todas" className={s.seeAll}>Ver todas<span className={s.seeAllWide}> las tiendas</span></a>}
          </div>
          {loadError && !stores && (
            <div role="alert" className={s.error}>
              <p>No pudimos cargar las tiendas. Revisa tu conexión y vuelve a intentarlo.</p>
              <button type="button" className={s.emptyAction} onClick={onRetry}>Reintentar</button>
            </div>
          )}
          {!stores && !loadError && <p className={s.sectionText} role="status">Cargando tiendas…</p>}
          {stores && !stores.length && <p className={s.empty}>Todavía no hay tiendas abiertas. Vuelve pronto.</p>}
          <ul className={s.storeRow}>
            {(stores ?? []).slice(0, 8).map((st) => <li key={st.code}><StoreCard store={st} /></li>)}
          </ul>
        </div>
      </section>

      <div className={s.content}>
        {(feed || feedDone) && (
          <div className={`${s.section} ${s.liveDuo}`}>
            <section aria-labelledby="live-title">
              <div className={s.sectionHead}>
                <div>
                  <h2 id="live-title" className={`${s.sectionTitle} ${s.liveHeading}`}>En vivo ahora</h2>
                  <p className={`${s.sectionText} ${lives.length > 0 ? '' : s.howIntro}`}>{lives.length > 0 ? 'Entra y pide con «Lo quiero».' : 'Ahora no hay tiendas en vivo. Así funciona:'}</p>
                </div>
                {lives.length > 0 && <a href="/tiendas/vivos" className={s.seeAll} aria-label="Ver todos los vivos">Ver todos<span className={s.seeAllWide}> los vivos</span><MpIcon name="chevron" className={s.seeAllIcon} /></a>}
              </div>
              {lives.length > 0 ? (
                <ul className={s.reels}>{lives.slice(0, REELS).map((l) => <li key={l.id}><LiveReel live={l} /></li>)}</ul>
              ) : (
                <HowItWorks steps={LIVE_STEPS} label="Así se compra en un vivo" />
              )}
            </section>
            <section aria-labelledby="auctions-title">
              <div className={s.sectionHead}>
                <div>
                  <h2 id="auctions-title" className={`${s.sectionTitle} ${s.liveHeading}`}>Subastas</h2>
                  <p className={`${s.sectionText} ${auctions.length > 0 ? '' : s.howIntro}`}>{auctions.length > 0 ? 'Puja antes de que termine el tiempo.' : 'Ahora no hay subastas abiertas. Así funciona:'}</p>
                </div>
                {auctions.length > 0 && <a href="/tiendas/vivos#auctions" className={s.seeAll} aria-label="Ver todas las subastas">Ver todas<span className={s.seeAllWide}> las subastas</span><MpIcon name="chevron" className={s.seeAllIcon} /></a>}
              </div>
              {auctions.length > 0 ? (
                <ul className={s.reels}>{auctions.slice(0, REELS).map((x) => <li key={x.id}><AuctionReel auction={x} onEnd={reload} /></li>)}</ul>
              ) : (
                <HowItWorks steps={AUCTION_STEPS} label="Así funciona una subasta" />
              )}
            </section>
          </div>
        )}
      </div>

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
              <p className={`${s.sellText} ${s.onPhone}`}>Personaliza tu tienda, vende en vivo en YouTube o Facebook, publica subastas y cobra con QR.</p>
              <a href={SELL_URL} className={s.sellCta}>Crear mi tienda</a>
            </div>
            <ul className={`${s.sellList} ${s.onComputer}`}>
              <li><strong>Personaliza</strong>Colores, banner y promociones de tu marca.</li>
              <li><a href={SELL_LIVE_URL} className={s.sellItemLink}><strong>Vende en vivo</strong>Transmite en YouTube o Facebook y recibe pedidos.</a></li>
              <li><a href={SELL_LIVE_URL} className={s.sellItemLink}><strong>Subastas</strong>Publica una subasta con tiempo y puja mínima.</a></li>
              <li><strong>Cobra con QR</strong>El dinero llega a tu cuenta cada día.</li>
            </ul>
          </div>
        </div>
      </section>
      </main>

      <MarketFooter />
    </div>
  );
}
