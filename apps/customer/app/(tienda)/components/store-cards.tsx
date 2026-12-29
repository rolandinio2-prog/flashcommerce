"use client";

import { useSyncExternalStore } from "react";

import { Icon } from "./fp-icons";
import type { Catalog } from "./flash-menu-client";
import { BackToFastPay, noSubscribe, partOfFastPay } from "./store-header";
import { BarOrdersButton } from "./store-extras";
import s from "./store-page.module.css";

/** V7 Tarjetas: back (on a phone its own row, which scrolls away), search and «Mis pedidos». It stays pinned; the current order has its own bar at the bottom. */
export function StoreCardsBar({ atTable, search, onSearch, onOpenOrders }: {
  atTable: boolean; search: string; onSearch: (value: string) => void; onOpenOrders: () => void;
}) {
  const showBack = useSyncExternalStore(noSubscribe, partOfFastPay, () => false) && !atTable;
  return (
    <>
    {showBack && <div className={s.cardsBackRow}><BackToFastPay className={s.cardsBackPhone} /></div>}
    <div className={s.cardsSticky}>
      <div className={s.cardsBar}>
        {showBack && <BackToFastPay className={s.cardsBack} />}
        <label className={s.cardsSearch}>
          <Icon name="search" size={18} />
          <input type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Buscar en la tienda" aria-label="Buscar en la tienda" autoComplete="off" enterKeyHint="search" />
        </label>
        <BarOrdersButton onOpen={onOpenOrders} />
      </div>
    </div>
    </>
  );
}

/** T4: below this many products, one grid with every product; the categories filter it. */
const SMALL_CATALOG = 9;
const SPECIAL = ["guarniciones", "bebidas", "jugos", "salsas"];
export function isSmallCatalog(catalog: Catalog) {
  const filled = catalog.categories.filter((c) => c.products.length > 0);
  return !filled.some((c) => SPECIAL.includes(c.slug))
    && filled.reduce((n, c) => n + c.products.filter((p) => !p.presentationParentId && !p.garnishParentId).length, 0) < SMALL_CATALOG;
}

/**
 * The business's cover photo or, without one, up to three of its products, each from another category.
 * T4: a small catalog without a cover shows none, so its products are not repeated right above the grid.
 */
export function StoreCardsPhotos({ catalog }: { catalog: Catalog }) {
  if (!catalog.tenant.coverUrl && isSmallCatalog(catalog)) return null;
  const products = catalog.categories
    .map((c) => c.products.find((p) => !p.presentationParentId && p.imageUrl && p.available)?.imageUrl)
    .filter((url): url is string => Boolean(url));
  const photos = catalog.tenant.coverUrl ? [catalog.tenant.coverUrl] : products.slice(0, 3);
  if (!photos.length) return null;
  return (
    <div className={s.cardsPhotos} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API */}
      {photos.map((url) => <img key={url} src={url} alt="" />)}
    </div>
  );
}
