"use client";
import { useSyncExternalStore, type Dispatch, type SetStateAction } from "react";

import LiveBanner from "./live-banner";
import { FollowStoreButton } from "./live-follow";
import StoreInfoBar from "./store-info-bar";
import { ShareStoreButton, StoreAuctionCard, StorePromotion } from "./store-extras";
import storeStyles from "./store-page.module.css";
import { storeInitials } from "./customer-order-labels";
import { Icon } from "./fp-icons";
import { customStoreHost } from "../../../lib/store-host";
import type { StoreLayout } from "./store-desktop";
import { StoreCardsPhotos } from "./store-cards";
import type { Catalog } from "./flash-menu-client";
import type { DiningTableContextResponse, TableReservation } from "../../../lib/flash-api";

interface StoreHeaderProps {
  catalog: Catalog;
  layout: StoreLayout;
  reservationPreorder: TableReservation | null;
  setReservationPreorder: Dispatch<SetStateAction<TableReservation | null>>;
  resetFulfillmentForm: () => void;
  formatOrderDateTime: (value: string) => string;
  tableContextLoading: boolean;
  tableContext: DiningTableContextResponse | null;
  tableContextError: string | null;
}

/**
 * Store header: logo and name, open/closed info, live banner, video feed link and the
 * reservation preorder / table QR notices. Moved unchanged out of FlashMenuClient (composition phase 7).
 */
export const noSubscribe = () => () => {};
/** FastPay or a store's subdomain, not the business's own domain. */
export const partOfFastPay = () => !customStoreHost(window.location.host);

/**
 * M7 «Volver a FastPay» (Uthhx, G1dtl): from a store's subdomain, /tiendas continues in FastPay (tiendas/layout.tsx).
 * Not on a business's own domain, nor when ordering from a table QR.
 */
export function BackToFastPay({ className }: { className: string }) {
  return <a href="/tiendas" className={className}><Icon name="arrowLeft" size={20} />Volver a FastPay</a>;
}

export default function StoreHeader({
  catalog,
  layout,
  reservationPreorder,
  setReservationPreorder,
  resetFulfillmentForm,
  formatOrderDateTime,
  tableContextLoading,
  tableContext,
  tableContextError,
}: StoreHeaderProps) {
  const showBack = useSyncExternalStore(noSubscribe, partOfFastPay, () => false) && !tableContext;
  const cards = layout === "TARJETAS";
  // Fogón, Colección and Escaparate draw their own cover above this header (store-fogon.tsx, store-coleccion.tsx, store-escaparate.tsx).
  const ownCover = layout === "FOGON" || layout === "COLECCION" || layout === "ESCAPARATE";
  return (
    <header className={storeStyles.header}>
      {/* T1: on a phone the store opens with its own cover (computers show it in the store style's cover). */}
      {catalog.tenant.coverUrl && !tableContext && !ownCover && (
        <div className={storeStyles.phoneCover} style={{ backgroundImage: `url(${catalog.tenant.coverUrl})` }} aria-hidden="true" />
      )}
      <div className={storeStyles.headerInner}>
        {showBack && !cards && !ownCover && (
          <BackToFastPay className={storeStyles.backToStores} />
        )}
        {/* Design v3 "Store Identity": the store's logo next to its name; actions stay FastPay blue. */}
        <div className={cards ? storeStyles.cardsCover : storeStyles.plain}>
        {!ownCover && <div className={storeStyles.identity}>
          {catalog.tenant.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- business logo served by the API
            <img src={catalog.tenant.logoUrl} alt="" width={56} height={56} className={storeStyles.logo} fetchPriority="high" />
          ) : (
            <span aria-hidden="true" className={storeStyles.logoText} style={catalog.tenant.brandColor ? { background: catalog.tenant.brandColor } : undefined}>{storeInitials(catalog.tenant.name)}</span>
          )}
          <div className={storeStyles.titleBlock}>
            <h1 className={storeStyles.name}>{catalog.tenant.name}</h1>
            <p className={storeStyles.branch}>{catalog.branch.name}</p>
          </div>
        </div>}

        {/* T1: follow the store's lives and share it. */}
        {!tableContext && (
          <div className={storeStyles.storeActions}>
            <FollowStoreButton tenant={catalog.tenant.code} branch={catalog.branch.code} store={catalog.tenant.name} />
            {!ownCover && <ShareStoreButton store={catalog.tenant.name} />}
          </div>
        )}

        {/* Etapa 1: open/closed, how it delivers and how it can be paid. */}
        {!ownCover && <StoreInfoBar cards={cards} tenant={catalog.tenant.code} branch={catalog.branch.code} />}
        {cards && !tableContext && <div className={storeStyles.cardsShare}><ShareStoreButton compact store={catalog.tenant.name} /></div>}
        {cards && <StoreCardsPhotos catalog={catalog} />}
        </div>

        {/* Live Social: live now or the next scheduled live (only when the business has Live). */}
        <LiveBanner tenant={catalog.tenant.code} branch={catalog.branch.code} />

        {/* T2: the store's promotion while it lasts. */}
        {!tableContext && <StorePromotion promotion={catalog.tenant.promotion} />}

        {/* T1: the auction running in the store's live. */}
        {!tableContext && <StoreAuctionCard tenant={catalog.tenant.code} branch={catalog.branch.code} />}

        {/* R5c: product videos feed (Tarjetas shows «Ver video» on each product and Escaparate has its own section). */}
        {!cards && layout !== "ESCAPARATE" && catalog.categories.some((c) => c.products.some((p) => p.video)) && (
          <a
            href={`/videos/${encodeURIComponent(catalog.tenant.code)}/${encodeURIComponent(catalog.branch.code)}`}
            className="mt-4 flex items-center justify-between rounded-2xl bg-zinc-950 px-4 py-3 font-bold text-white"
          >
            <span>▶ Mira los productos en video</span>
            <span aria-hidden="true">›</span>
          </a>
        )}

        {reservationPreorder && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-sky-700">
                Pedido anticipado para tu reserva
              </p>
              <p className="mt-1 font-bold text-sky-950">
                {reservationPreorder.reservationCode},{" "}
                {reservationPreorder.table.code},{" "}
                {formatOrderDateTime(reservationPreorder.reservedFor)}
              </p>
              <p className="mt-1 text-sm text-sky-800">
                Agrega productos al carrito. La mesa no se ocupará hasta el
                check-in.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setReservationPreorder(null);
                resetFulfillmentForm();
              }}
              className="rounded-xl border border-sky-300 bg-white px-4 py-2 text-sm font-bold text-sky-900"
            >
              Cancelar pedido anticipado
            </button>
          </div>
        )}

        {tableContextLoading && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
            Identificando la mesa del código QR...
          </div>
        )}

        {tableContext && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Pedido desde la mesa
              </p>
              <p className="mt-1 text-lg font-black text-emerald-950">
                {tableContext.table.code}, {tableContext.table.name}
              </p>
            </div>

            <span className="rounded-full bg-emerald-200 px-3 py-1 text-xs font-bold text-emerald-900">
              Mesa identificada
            </span>
          </div>
        )}

        {tableContextError && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {tableContextError}
          </div>
        )}
      </div>
    </header>
  );
}
