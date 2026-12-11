'use client';

import { useEffect, useState } from 'react';

import type { MarketplaceStore } from '../../../lib/flash-api';
export { RUBROS, rubroFromSlug } from './marketplace-rubros';
import { storePath } from '../../../lib/store-wording';
import { Icon, type IconName } from './fp-icons';
import s from './marketplace.module.css';

/* M1/M2 marketplace (design/marketplace/fastpay-marketplace.pen, design/marketplace/PLAN.md). */

/** Where «Crear mi tienda» leads; until a seller signup exists it points at the «Vende» band. */
export const SELL_URL = process.env.NEXT_PUBLIC_SELLER_SIGNUP_URL || '/tiendas#vende';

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

/** Where a store opens: its only (open) branch's catalog, or the branch picker. */
export function storeHref(store: MarketplaceStore) {
  const open = store.branches.filter((b) => b.open);
  const pool = open.length ? open : store.branches;
  return pool.length === 1 ? storePath(store.category, store.code, pool[0].code) : storePath(store.category, store.code);
}

export function liveHref(tenant: string, branch: string) {
  return `/live/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;
}

/** "04:12" until the auction ends; refreshes every second, «Terminó» at zero. */
export function Countdown({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const left = Math.max(0, Math.floor((Date.parse(endsAt) - now) / 1000));
  if (!left) return <>Terminó</>;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const sec = left % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return <>{h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`}</>;
}

export function MpIcon({ name, className }: { name: IconName; className?: string }) {
  return <Icon name={name} className={className ?? s.icon} />;
}

/** Top bar of the marketplace pages: brand, optional search and «Crear mi tienda». */
export function MarketBar({ search, back }: { search?: React.ReactNode; back?: string }) {
  return (
    <header className={s.bar}>
      <div className={s.barInner}>
        {back ? (
          <a href={back} className={s.iconButton} aria-label="Volver al inicio"><MpIcon name="back" /></a>
        ) : null}
        <a href="/tiendas" className={`${s.brand} ${back ? s.brandWide : ''}`}>FastPay</a>
        {search ?? <span className={s.barSpacer} />}
        <a href={SELL_URL} className={s.sellButton}>Crear mi tienda</a>
      </div>
    </header>
  );
}

export function MarketFooter() {
  return (
    <footer className={s.footer}>
      <div className={s.footerInner}>
        <p>FastPay, Santa Cruz de la Sierra</p>
        <a href={SELL_URL}>Crear mi tienda</a>
      </div>
    </footer>
  );
}
