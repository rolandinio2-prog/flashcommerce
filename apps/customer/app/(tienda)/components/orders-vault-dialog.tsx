"use client";
import { useEffect, useRef, useState } from "react";

import OrdersDialog from "./orders-dialog";
import SignInDialog from "./sign-in-dialog";
import vaultStyles from "./orders-history.module.css";
import RecoveryCodeInput from "./recovery-code-input";
import RecoveryLogin from "./recovery-login";
import { Icon } from "./fp-icons";
import { orderMoney } from "./order-product-card";
import { storeInitials, getCustomerOrderStatusLabel, getCustomerPaymentStatusLabel } from "./customer-order-labels";
import { useOrdersVault } from "./orders-vault-context";
import AppVersionLabel from "../../_shared/app-version-label";
import { askConfirm } from "../../_shared/confirm-dialog";

/** Mis pedidos: the order in progress, earlier orders and customer recovery. Moved unchanged out of FlashMenuClient (composition phase 6c). */
export default function OrdersVaultDialog() {
  const {
    catalog,
    accountsOn,
    syncCustomerRecoveryOrders,
    checkoutProfile,
    customerRecoveryAuthenticated,
    customerRecoveryBusy,
    customerRecoveryError,
    customerRecoveryMessage,
    customerRecoveryPhone,
    customerRecoveryPin,
    customerRecoverySelectedTrackingToken,
    handleEnrollCustomerRecovery,
    handleLoginCustomerRecovery,
    handleLogoutCustomerRecovery,
    openOrderVaultEntry,
    orderVault,
    orderVaultBusy,
    orderVaultError,
    removeOrderVaultEntry,
    setCustomerRecoveryError,
    setCustomerRecoveryMessage,
    setCustomerRecoveryPhone,
    setCustomerRecoveryPin,
    setCustomerRecoverySelectedTrackingToken,
    setOrderVaultOpen,
  } = useOrdersVault();
  const [signIn, setSignIn] = useState(false);
  const account = accountsOn && customerRecoveryAuthenticated;
  const title = useRef<HTMLHeadingElement>(null);
  const signedIn = useRef(false);
  useEffect(() => { if (account && signedIn.current) { signedIn.current = false; title.current?.focus(); } }, [account]);

  return (
    <OrdersDialog onClose={() => {setOrderVaultOpen(false); setCustomerRecoveryPin('');}}>
      {(() => {
        // Design v3 Mis pedidos (t1cYg): the order in progress as a band, earlier orders as rows.
        const active = orderVault.filter(entry => entry.status !== 'COMPLETED' && entry.status !== 'CANCELLED');
        const past = orderVault.filter(entry => !active.includes(entry));
        const logo = <span aria-hidden="true" className={vaultStyles.logo} style={catalog.tenant.brandColor ? { background: catalog.tenant.brandColor } : undefined}>{storeInitials(catalog.tenant.name)}</span>;
        const when = (iso: string) => new Date(iso).toLocaleDateString("es-BO", { day: "numeric", month: "long", timeZone: catalog.branch.timezone });
        // Design v3 wording: "Entregado", "Retirado en tienda", "Cancelado, sin cobro".
        const pastStatus = (entry: typeof orderVault[number]) => entry.status === 'CANCELLED'
          ? (entry.paymentStatus === 'PAID' ? 'Cancelado, mira el detalle en el seguimiento' : entry.paymentStatus === 'REFUNDED' || entry.paymentStatus === 'REFUND_PENDING' ? `Cancelado, ${getCustomerPaymentStatusLabel(entry.paymentStatus).toLowerCase()}` : 'Cancelado, sin cobro')
          : entry.status === 'COMPLETED' ? (entry.orderType === 'DELIVERY' ? 'Entregado' : entry.orderType === 'DINE_IN' ? 'Servido en el local' : 'Retirado en tienda')
          : `${getCustomerOrderStatusLabel(entry.status)}, ${getCustomerPaymentStatusLabel(entry.paymentStatus).toLowerCase()}`;
        const related = (entry: typeof orderVault[number]) => entry.orderGroup ? orderVault.filter(c => c.trackingToken !== entry.trackingToken && c.orderGroup === entry.orderGroup) : [];
        const groupNote = (entry: typeof orderVault[number]) => related(entry).length > 0
          ? <p className={vaultStyles.group} data-order-group-related="true">Va junto con {related(entry).map(c => `#${c.orderNumber}`).join(", ")}</p> : null;
        return <>
          {orderVaultBusy && <p className={vaultStyles.note} role="status">Actualizando pedidos…</p>}
          {orderVaultError && <p className={vaultStyles.error} role="alert">{orderVaultError}</p>}
          {!orderVaultBusy && orderVault.length === 0 && <div className={vaultStyles.empty}>
            <h3>Aún no hay pedidos aquí</h3>
            <p>{account ? 'Los pedidos que hagas en esta tienda con tu cuenta aparecen aquí.' : accountsOn ? 'Si pediste desde otro celular o navegador, ingresa y aparecen aquí.' : 'Si pediste desde otro celular o navegador, recupéralos con tu número y tu código.'}</p>
          </div>}
          {active.length > 0 && <section aria-labelledby="vault-current-title" className={vaultStyles.section}>
            <h3 id="vault-current-title">En curso</h3>
            {active.map(entry => <article key={entry.trackingToken} className={vaultStyles.band}>
              <p className={vaultStyles.bandOrder}>Pedido #{entry.orderNumber} de {catalog.tenant.name}</p>
              <p className={vaultStyles.bandStatus}>{getCustomerOrderStatusLabel(entry.status)}</p>
              <p className={vaultStyles.bandNote}>{getCustomerPaymentStatusLabel(entry.paymentStatus)}, {orderMoney(entry.total, entry.currency)}</p>
              {groupNote(entry)}
              <button type="button" disabled={orderVaultBusy} onClick={() => void openOrderVaultEntry(entry)} className={vaultStyles.bandButton}>Ver seguimiento<Icon name="chevron" size={18} /></button>
            </article>)}
          </section>}
          {past.length > 0 && <section aria-labelledby="vault-past-title" className={vaultStyles.section}>
            <h3 id="vault-past-title">Anteriores</h3>
            <ul className={vaultStyles.rows}>
              {past.map(entry => <li key={entry.trackingToken} className={vaultStyles.row}>
                <div className={vaultStyles.rowTop}>
                  {logo}
                  <div className={vaultStyles.rowText}>
                    <strong>{catalog.tenant.name}</strong>
                    <span>Pedido #{entry.orderNumber}, {when(entry.createdAt)}</span>
                  </div>
                  <b className={entry.status === 'CANCELLED' ? vaultStyles.amountMuted : vaultStyles.amount}>{orderMoney(entry.total, entry.currency)}</b>
                </div>
                {groupNote(entry)}
                <div className={vaultStyles.rowBottom}>
                  <span className={vaultStyles.status} data-order-state={entry.status}>
                    <Icon name={entry.status === 'CANCELLED' ? 'cancel' : entry.status === 'COMPLETED' ? 'check' : 'timer'} size={16} />
                    {pastStatus(entry)}
                  </span>
                  <span className={vaultStyles.rowActions}>
                    <button type="button" disabled={orderVaultBusy} onClick={() => void openOrderVaultEntry(entry)} className={vaultStyles.secondary}>Ver pedido</button>
                    <button type="button" disabled={orderVaultBusy} aria-label={`Quitar el pedido #${entry.orderNumber} de Mis pedidos`} className={vaultStyles.remove}
                      onClick={async () => { if (await askConfirm({ title: `¿Quitar el pedido #${entry.orderNumber} de Mis pedidos?`, body: "La tienda conserva el pedido.", ok: "Quitar", cancel: "Volver", danger: true })) removeOrderVaultEntry(entry.trackingToken); }}>Quitar</button>
                  </span>
                </div>
              </li>)}
            </ul>
          </section>}
        </>;
      })()}

      <section className={vaultStyles.recovery} aria-label="Recuperar mis pedidos">
        {customerRecoveryAuthenticated ? <div className={vaultStyles.recoveryOn}>
          <Icon name="check" size={22} />
          <div>
            <h3 ref={title} tabIndex={-1}>Tus pedidos están protegidos</h3>
            {checkoutProfile && <p>{checkoutProfile.fullName ? `${checkoutProfile.fullName}, ` : ''}{checkoutProfile.phone}</p>}
            <p>{account ? 'Ingresa con tu celular en otro equipo y los verás ahí.' : 'Puedes verlos en otro celular con tu número y tu código.'}</p>
            <button type="button" disabled={customerRecoveryBusy} onClick={() => void handleLogoutCustomerRecovery()} className={vaultStyles.link}>{account ? 'Cerrar sesión' : 'Salir en este celular'}</button>
          </div>
        </div> : accountsOn ? <div className={vaultStyles.recoveryStep}>
          <h3>Ve tus pedidos en cualquier celular</h3>
          <p>Ingresa con tu número y aparecen los pedidos que hiciste en esta tienda con tu cuenta.</p>
          <button type="button" className={vaultStyles.primary} onClick={() => setSignIn(true)}>Ingresar</button>
          {signIn && <SignInDialog onClose={() => setSignIn(false)} onDone={() => { signedIn.current = true; setSignIn(false); void syncCustomerRecoveryOrders(true); }} />}
        </div> : <>
          <RecoveryLogin phone={customerRecoveryPhone} code={customerRecoveryPin} busy={customerRecoveryBusy}
            onPhone={value => { setCustomerRecoveryPhone(value); setCustomerRecoveryPin(''); setCustomerRecoveryError(null); setCustomerRecoveryMessage(null); }}
            onCode={value => { setCustomerRecoveryPin(value); setCustomerRecoveryError(null); setCustomerRecoveryMessage(null); }}
            onSubmit={() => void handleLoginCustomerRecovery()} />
          {orderVault.length > 0 && <details className={vaultStyles.enroll}>
            <summary>¿Aún no tienes código? Actívalo con un pedido</summary>
            <p>Elige un pedido y escribe el celular y el código que usaste al pedir.</p>
            <label>Pedido
              <select value={customerRecoverySelectedTrackingToken || orderVault[0]?.trackingToken || ""} onChange={(event) => setCustomerRecoverySelectedTrackingToken(event.target.value)}>
                {orderVault.map(entry => <option key={entry.trackingToken} value={entry.trackingToken}>Pedido #{entry.orderNumber}</option>)}
              </select>
            </label>
            <label>Celular
              <input type="tel" autoComplete="tel" value={customerRecoveryPhone} onChange={(event) => { setCustomerRecoveryPhone(event.target.value); setCustomerRecoveryError(null); setCustomerRecoveryMessage(null); }} />
            </label>
            <div className={vaultStyles.enrollCode}>
              <label htmlFor="order-recovery-code">Código de recuperación</label>
              <RecoveryCodeInput id="order-recovery-code" value={customerRecoveryPin} disabled={customerRecoveryBusy} boxed
                onChange={value => { setCustomerRecoveryPin(value); setCustomerRecoveryError(null); setCustomerRecoveryMessage(null); }}/>
            </div>
            <button type="button" disabled={customerRecoveryBusy} onClick={() => void handleEnrollCustomerRecovery()} className={vaultStyles.primary}>Activar recuperación</button>
          </details>}
        </>}
        {customerRecoveryError && <p role="alert" className={vaultStyles.error}>{customerRecoveryError}</p>}
        {customerRecoveryMessage && <p role="status" className={vaultStyles.ok}>{customerRecoveryMessage}</p>}
      </section>
      <AppVersionLabel className={vaultStyles.version} />
    </OrdersDialog>
  );
}
