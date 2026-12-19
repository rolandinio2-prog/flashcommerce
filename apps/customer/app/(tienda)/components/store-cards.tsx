"use client";

import { useSyncExternalStore } from "react";

import { Icon } from "./fp-icons";
import type { Catalog } from "./flash-menu-client";
import { insideFastPay, noSubscribe } from "./store-header";
import { BarOrdersButton } from "./store-extras";
import s from "./store-page.module.css";

/** V7 Tarjetas: back, search, «Mis pedidos» and, on a computer, the current order. It stays pinned. */
export function StoreCardsBar({ atTable, search, onSearch, orderTotal, onOpenOrder, onOpenOrders }: {
  atTable: boolean; search: string; onSearch: (value: string) => void; orderTotal: string | null; onOpenOrder: () => void; onOpenOrders: () => void;
}) {
  const showBack = useSyncExternalStore(noSubscribe, insideFastPay, () => false) && !atTable;
  return (
    <div className={s.cardsSticky}>
      <div className={s.cardsBar}>
        {showBack && <a href="/tiendas" className={s.cardsIcon} aria-label="Volver a tiendas" title="Volver a tiendas"><Icon name="back" size={20} /></a>}
        <label className={s.cardsSearch}>
          <Icon name="search" size={18} />
          <input type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Buscar en la tienda" aria-label="Buscar en la tienda" autoComplete="off" enterKeyHint="search" />
        </label>
        <div className={s.cardsOrderSlot}>
          <BarOrdersButton onOpen={onOpenOrders} />
          {orderTotal && <button type="button" className={s.cardsOrder} onClick={onOpenOrder}><Icon name="bag" size={20} />Ver mi pedido, {orderTotal}</button>}
        </div>
      </div>
    </div>
  );
}

/** The business's cover photo or, without one, up to three of its products, each from another category. */
export function StoreCardsPhotos({ catalog }: { catalog: Catalog }) {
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
