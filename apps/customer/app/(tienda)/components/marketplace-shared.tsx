'use client';

import { useEffect, useRef, useState } from 'react';

import { AssistantLauncher } from './assistant-chat';

import type { MarketplaceLive, MarketplaceStore } from '../../../lib/flash-api';
import { COMPANY, LEGAL } from '../../../lib/legal';
import { formatMoney } from '../../../lib/money';
import { RUBROS } from './marketplace-rubros';
export { RUBROS, rubroFromSlug } from './marketplace-rubros';
import { storeOrigin } from '../../../lib/store-host';
import { storePath } from '../../../lib/store-wording';
import AccountLink from './account-link';
import { Icon, type IconName } from './fp-icons';
import s from './marketplace.module.css';

type MarketplaceLiveItem = MarketplaceLive['lives'][number];
type MarketplaceAuction = MarketplaceLive['auctions'][number];

/* M1/M2 marketplace (design/marketplace/fastpay-marketplace.pen, design/marketplace/PLAN.md). */

/** Where «Crear mi tienda» leads; until a seller signup exists it points at the «Vende» band. */
export const SELL_URL = process.env.NEXT_PUBLIC_SELLER_SIGNUP_URL || '/vender';

/** "Mr. Pollo" → "MP", "Boutique Lisbeth" → "BL". */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0]?.slice(0, 2) ?? '').toUpperCase();
}

/** A store's own color when it chose one with enough contrast for white text (P3 checks it); else FastPay ink. */
export function brandOf(color: string | null | undefined) {
  return color && /^#[0-9A-F]{6}$/i.test(color) ? color : 'var(--tinta)';
}

export function StoreLogo({ name, logoUrl, color, size = 48 }: { name: string; logoUrl: string | null; color?: string | null; size?: number }) {
  if (logoUrl)
    // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
    return <img src={logoUrl} alt="" width={size} height={size} className={s.logo} style={{ width: size, height: size }} />;
  return (
    <span aria-hidden="true" className={`${s.logo} ${s.logoText}`} style={{ width: size, height: size, background: brandOf(color), fontSize: Math.round(size * 0.36) }}>
      {initials(name)}
    </span>
  );
}

/** M7: the store's own address. The installed app stays in FastPay's: notices only work there. */
function ownAddress(store: MarketplaceStore | undefined, query: Record<string, string>) {
  if (!store?.subdomain || typeof window === 'undefined') return null;
  if ((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) return null;
  const origin = storeOrigin(store.subdomain, window.location.host);
  const params = new URLSearchParams(query);
  return origin && `${origin}/${params.size ? `?${params}` : ''}`;
}

/** Where a store opens: its own address or, without one, its path; on its only (open) branch or the branch picker. */
export function storeHref(store: MarketplaceStore) {
  const open = store.branches.filter((b) => b.open);
  const pool = open.length ? open : store.branches;
  const only = pool.length === 1 ? pool[0].code : undefined;
  return ownAddress(store, only && store.branches.length > 1 ? { branch: only } : {}) ?? storePath(store.category, store.code, only);
}

/** A search result opens the branch that has it, and the product. `store` is unknown until the list of stores loads. */
export function resultHref(store: MarketplaceStore | undefined, code: string, branch: string, product?: string) {
  const own = ownAddress(store, { ...(product || (store?.branches.length ?? 0) > 1 ? { branch } : {}), ...(product ? { producto: product } : {}) });
  return own ?? `${storePath(store?.category, code, branch)}${product ? `?producto=${encodeURIComponent(product)}` : ''}`;
}

export function liveHref(tenant: string, branch: string) {
  return `/live/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;
}

/** Seconds until the auction ends, every second; `onEnd` runs once, just after the time is up, when the API has closed it. */
export function useSecondsLeft(endsAt: string, onEnd?: () => void) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 1000));
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (left || told.current === endsAt) return;
    const t = window.setTimeout(() => { told.current = endsAt; onEnd?.(); }, 1500);
    return () => window.clearTimeout(t);
  }, [left, endsAt, onEnd]);
  return left;
}

/** "4:12" until the auction ends, like the clock inside the live. */
export function Countdown({ left }: { left: number }) {
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const sec = left % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return <>{h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`}</>;
}

export function MpIcon({ name, className }: { name: IconName; className?: string }) {
  return <Icon name={name} className={className ?? s.icon} />;
}

/** Top bar of the marketplace pages: brand, optional search and «Crear mi tienda».
    With `back`, the phone bar is only Volver + search (design CzXbP, oIQ5U, JrvCQ, Z95o5L); the links stay on desktop. */
export function MarketBar({ search, back }: { search?: React.ReactNode; back?: string }) {
  return (
    <header className={s.bar}>
      <div className={`${s.barInner} ${back ? s.barBack : ''}`}>
        {back ? (
          <a href={back} className={s.iconButton} aria-label="Volver al inicio"><MpIcon name="back" /></a>
        ) : null}
        <a href="/tiendas" className={`${s.brand} ${back ? s.brandWide : ''}`}><span className={s.brandMark} aria-hidden="true"><MpIcon name="bolt" /></span>FastPay</a>
        <p className={s.place}><MpIcon name="pin" /><span><small>Comprando en</small>Santa Cruz</span></p>
        {search ?? <span className={s.barSpacer} />}
        <a href={SELL_URL} className={s.sellButton}><MpIcon name="store" className={s.barIcon} />Crear mi tienda</a>
        <AccountLink className={s.accountLink} />
      </div>
    </header>
  );
}

/** The originals on Wikimedia Commons of the photos in public/images/santa-cruz. */
const PHOTO_SOURCES = [
  ['Casco viejo', 'Santa_Cruz_de_la_Sierra_3.jpg'],
  ['Catedral de San Lorenzo', 'Catedral_Basílica_Menor_de_San_Lorenzo,_Santa_Cruz_de_la_Sierra_recorte.jpg'],
  ['Equipetrol', 'Skyline_of_the_Equipetrol_Neighborhood.jpg'],
  ['Plaza 24 de Septiembre', 'Plaza_24_de_Septiembre,_Santa_Cruz_de_la_Sierra.jpg'],
];

/** Who runs FastPay is always shown; Términos and Privacidad once their texts are in force; «Ayuda» has no page yet.
    `home`: tells where the orders are (M7) and credits the Santa Cruz photos, as their license (CC BY-SA 4.0) requires. */
export function MarketFooter({ home }: { home?: boolean }) {
  return (
    <>
    {/* FastPay help chat (design/chat/PLAN.md, Asistente FastPay G8GzO) on every marketplace page. */}
    <AssistantLauncher store={null} aboveNav />
    <footer className={s.footer}>
      <div className={s.footerInner}>
        <div className={s.footerText}>
          <p>FastPay, Santa Cruz de la Sierra</p>
          {home && <p className={s.footerHint}>Tus pedidos están en la tienda donde compraste.</p>}
          <small>Un servicio de {COMPANY.name}, NIT {COMPANY.taxId}, {COMPANY.address}.</small>
          {home && (
            <>
              <small>Fotos de Santa Cruz: Parallelepiped09 en Wikimedia Commons, licencia CC BY-SA 4.0, recortadas.</small>
              <details className={s.photoCredit}>
                <summary>Créditos de las fotos</summary>
                <ul>
                  {PHOTO_SOURCES.map(([name, file]) => <li key={file}><a href={`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`} rel="noopener">{name}, foto original</a></li>)}
                  <li><a href="https://creativecommons.org/licenses/by-sa/4.0/deed.es" rel="license noopener">Licencia CC BY-SA 4.0</a></li>
                </ul>
              </details>
            </>
          )}
        </div>
        <nav className={s.footerLinks} aria-label="Enlaces">
          {!LEGAL.draft && <><a href="/terminos">Términos</a><a href="/privacidad">Privacidad</a></>}
          <a href={SELL_URL}>Crear mi tienda</a>
        </nav>
      </div>
    </footer>
    </>
  );
}

/** The bar's search box (M1/M2): searches products, stores and lives. */
export function SearchForm({ big, defaultValue }: { big?: boolean; defaultValue?: string }) {
  return (
    <form action="/tiendas/buscar" method="get" role="search" className={big ? s.heroSearch : s.barSearch}>
      <label className={s.searchField}>
        <MpIcon name="search" />
        <span className={s.sr}>Buscar productos, tiendas o vivos</span>
        <input type="search" name="q" defaultValue={defaultValue} minLength={2} maxLength={60} required placeholder={big ? '¿Qué estás buscando hoy?' : 'Busca productos, tiendas o vivos'} autoComplete="off" />
      </label>
      {big && <button type="submit" className={s.searchButton}>Buscar</button>}
    </form>
  );
}

/** T6 (f0bA6, Q3cOd): a few stores and the way to all of them, where there is nothing else to show. */
export function StoreRows({ title, stores }: { title: string; stores: MarketplaceStore[] }) {
  if (!stores.length) return null;
  return (
    <section aria-label={title}>
      <h2 className={s.pageSectionTitle}>{title}</h2>
      <ul className={s.rowList}>
        {stores.slice(0, 3).map((st) => (
          <li key={st.code}>
            <a className={s.rowLink} href={storeHref(st)}>
              <StoreLogo name={st.name} logoUrl={st.logoUrl} color={st.brandColor} size={52} />
              <span className={s.storeText}><span className={s.storeName}>{st.name}</span><span className={s.storeRubro}>{RUBROS[st.category].label}</span></span>
              <MpIcon name="chevron" className={s.rowArrow} />
            </a>
          </li>
        ))}
      </ul>
      <a href="/tiendas/todas" className={s.softCta}>Ver todas las tiendas</a>
    </section>
  );
}

/** T6 (B0LjpW, A5jGo): the only live on air takes the big place. */
export function LiveFeature({ live }: { live: MarketplaceLiveItem }) {
  return (
    <a className={s.feature} href={liveHref(live.store.code, live.store.branchCode)} style={live.thumbnailUrl ? { backgroundImage: `url(${live.thumbnailUrl})` } : undefined}>
      <span className={s.featureTags}>
        <span className={s.tagLive}>En vivo</span>
        {live.viewers > 0 && <span className={s.featureViewers}><MpIcon name="eye" className={s.eyeIcon} />{live.viewers} mirando</span>}
      </span>
      <span className={s.featureFoot}>
        <span className={s.featureText}><span className={s.featureStore}>{live.store.name}</span><span className={s.featureTitle}>{live.title}</span></span>
        <span className={s.featureButton}>Entrar al vivo</span>
      </span>
    </a>
  );
}

/** T6: a running auction as a row. At zero it offers the live, not a bid; the list is read again and drops or extends it. */
export function AuctionRow({ auction, onEnd }: { auction: MarketplaceAuction; onEnd?: () => void }) {
  const left = useSecondsLeft(auction.endsAt, onEnd);
  return (
    <a className={s.auctionRow} href={liveHref(auction.store.code, auction.store.branchCode)}>
      <span className={s.auctionPhoto} style={auction.imageUrl ? { backgroundImage: `url(${auction.imageUrl})` } : undefined}>{!auction.imageUrl && <MpIcon name="gavel" />}</span>
      <span className={s.auctionBody}>
        <span className={s.auctionName}>{auction.productName}</span>
        <span className={s.storeRubro}>{auction.store.name}</span>
        <span className={s.auctionFoot}>
          <span className={s.auctionFigure}><small>{auction.bidCount ? 'Puja actual' : 'Precio base'}</small><b>{formatMoney(auction.price)}</b></span>
          <span className={`${s.auctionFigure} ${s.auctionTime}`}><small>{left ? 'Termina en' : 'Subasta'}</small><b>{left ? <Countdown left={left} /> : 'Terminada'}</b></span>
          <span className={s.auctionGo}>{left ? 'Pujar' : 'Entrar'}</span>
        </span>
      </span>
    </a>
  );
}

const AUCTION_RULES = ['Ingresas con tu cuenta y eliges cuánto pujar', 'Si alguien puja al final, el tiempo se alarga un poco', 'Si ganas, pagas con QR antes del plazo y recoges en la tienda o coordinas la entrega'];
export function AuctionHow() {
  return (
    <div className={s.auctionHow}>
      <h3 className={s.auctionHowTitle}>Así funciona una subasta</h3>
      <ol>{AUCTION_RULES.map((text, i) => <li key={text}><span aria-hidden="true">{i + 1}</span>{text}</li>)}</ol>
    </div>
  );
}

/** Title block of the inner pages: breadcrumb (computer), title and summary. */
export function PageHead({ crumb, title, summary }: { crumb: string; title: string; summary?: React.ReactNode }) {
  return (
    <header className={s.browseHead}>
      <nav aria-label="Ruta" className={s.crumbs}><a href="/tiendas">Inicio</a><span aria-hidden="true">/</span><span>{crumb}</span></nav>
      <h1 className={s.browseTitle}>{title}</h1>
      {summary ? <p className={s.sectionText} aria-live="polite">{summary}</p> : null}
    </header>
  );
}

export function LiveReel({ live }: { live: MarketplaceLiveItem }) {
  return (
    <a className={s.reel} href={liveHref(live.store.code, live.store.branchCode)} style={live.thumbnailUrl ? { backgroundImage: `url(${live.thumbnailUrl})` } : undefined}>
      <span className={s.tagLive}>En vivo</span>
      <span className={s.reelFoot}>
        <span className={s.reelStore}>{live.store.name}</span>
        <span className={s.reelTitle}>{live.title}</span>
        {live.viewers > 0 && <span className={s.reelData}>{live.viewers === 1 ? '1 persona mirando' : `${live.viewers} personas mirando`}</span>}
        <span className={s.reelButton}>Entrar al vivo</span>
      </span>
    </a>
  );
}

/** At zero it offers the live, not a bid; the list is read again and drops or extends it. */
export function AuctionReel({ auction, onEnd }: { auction: MarketplaceAuction; onEnd?: () => void }) {
  const left = useSecondsLeft(auction.endsAt, onEnd);
  return (
    <a className={s.reel} href={liveHref(auction.store.code, auction.store.branchCode)} style={auction.imageUrl ? { backgroundImage: `url(${auction.imageUrl})` } : undefined}>
      <span className={s.tagAuction}><MpIcon name="gavel" className={s.tagIcon} />Subasta</span>
      <span className={s.reelFoot}>
        <span className={`${s.reelStore} ${s.reelStoreAuction}`}>{auction.store.name}</span>
        <span className={s.reelTitle}>{auction.productName}</span>
        <span className={s.reelBid}>{left ? <>Puja actual {formatMoney(auction.price)}, termina en <Countdown left={left} /></> : `Subasta terminada en ${formatMoney(auction.price)}`}</span>
        <span className={`${s.reelButton} ${left ? s.reelButtonBid : ''}`}>{left ? 'Pujar' : 'Entrar al vivo'}</span>
      </span>
    </a>
  );
}

function storeStatus(store: MarketplaceStore) {
  if (store.liveNow) return { label: 'En vivo ahora', tone: s.statusLive };
  if (store.branches.some((b) => b.open)) return { label: 'Abierto', tone: s.statusOpen };
  return { label: 'Cerrado por ahora', tone: s.statusClosed };
}

/** Without a cover, the panel shows the icon of the store's rubro. `wide`: photo beside the text, for a home with few stores (M6, GfNvP). */
export function StoreCard({ store, wide }: { store: MarketplaceStore; wide?: boolean }) {
  const status = storeStatus(store);
  return (
    <a className={`${s.storeCard} ${wide ? s.storeWide : ''}`} href={storeHref(store)}>
      {store.coverUrl
        ? <span className={s.storeCover} style={{ backgroundImage: `url(${store.coverUrl})` }} />
        : <span className={`${s.storeCover} ${s.storeCoverEmpty}`} aria-hidden="true"><MpIcon name={RUBROS[store.category].icon} /></span>}
      <span className={s.storeBody}>
        <span className={s.storeMark}>
          <StoreLogo name={store.name} logoUrl={store.logoUrl} color={store.brandColor} />
          <span className={s.storeText}>
            <span className={s.storeName}>{store.name}</span>
            <span className={s.storeRubro}>{RUBROS[store.category].label}</span>
          </span>
        </span>
        {wide ? (
          <span className={s.storeFoot}>
            <span className={`${s.status} ${status.tone}`}>{status.label}</span>
            <span className={s.storeGo}>Ver tienda<MpIcon name="chevron" className={s.barIcon} /></span>
          </span>
        ) : <span className={`${s.status} ${status.tone}`}>{status.label}</span>}
      </span>
    </a>
  );
}
