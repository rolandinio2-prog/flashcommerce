"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { isRestaurant } from "../../../lib/store-wording";
import CheckoutContact from "./checkout-contact";
import CheckoutModeSelector from "./checkout-mode-selector";
import DeliveryQuoteSummary from "./delivery-quote-summary";
import { Icon } from "./fp-icons";
import orderStyles from "./order-design.module.css";
import { formatMoney } from "../../../lib/money";
import { ProductPhoto } from "./order-product-card";
import { useCheckout } from "./checkout-context";
import { setStorePromotionsAccepted, useStorePromotions } from "../../../lib/store-promotions";
import { setShipChoice, useShipChoice, validShipDocument } from "../../../lib/ship-choice";

/**
 * The checkout dialog (T5, design/web gWo3J and DrpXG): the form on the left and the order with its total
 * on the right; one column on a phone, with the button always in view.
 */
export default function CheckoutPanel() {
  const {
    cartBusy,
    cartItems,
    cartReady,
    cashOnDeliveryAvailable,
    storeDelivery,
    catalog,
    checkoutError,
    checkoutFulfillmentValid,
    checkoutProfile,
    contactMode,
    currentDeliveryQuote,
    customerName,
    customerNotes,
    customerPhone,
    deliveryAddress,
    deliveryAddressError,
    deliveryAddressResolving,
    deliveryAddressSearching,
    deliveryAddressSuggestions,
    deliveryQuoteBusy,
    draftRestoring,
    editingContact,
    formatOrderDateTime,
    getMinimumPickupDateTime,
    handleDeliveryAddressChange,
    loadDiningTables,
    markContactEdited,
    openTableSelector,
    orderBusy,
    orderType,
    paymentChoice,
    registrationBusy,
    registrationEnabled,
    registrationError,
    registrationLoading,
    registrationMessage,
    registrationPin,
    registrationReady,
    registrationSaved,
    reservationPreorder,
    sameProfilePhone,
    guestCheckout,
    sauceSummary,
    saveCheckoutRegistration,
    scheduledFor,
    scheduledForError,
    selectDeliveryAddressSuggestion,
    selectedDeliveryAddress,
    selectedDiningTable,
    setCartOpen,
    setCheckoutError,
    setCheckoutOpen,
    setCheckoutProfile,
    setContactMode,
    setCustomerName,
    setCustomerNotes,
    setCustomerPhone,
    setDeliveryAddressSuggestions,
    setDeliveryMapOpen,
    setEditingContact,
    setOrderType,
    setPaymentChoice,
    setRegistrationError,
    setRegistrationPin,
    setScheduledFor,
    showSauces,
    submitOrder,
    tableContext,
    tablesError,
    tablesLoading,
    totalAmount,
  } = useCheckout();
  const ship = useShipChoice();
  // The keyboard starts in the checkout, not in the menu behind it.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  const panel = useRef<HTMLDivElement>(null);
  const backToCart = () => { setCheckoutOpen(false); setCheckoutError(null); setCartOpen(true); };
  // A modal keeps the keyboard inside: Tab wraps around and Escape goes back to the order.
  // Keys typed inside a nested <dialog> (map, sign-in) belong to that dialog.
  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const root = panel.current;
    if (!root || (event.target as HTMLElement).closest('dialog')) return;
    if (event.key === 'Escape') {
      if (!orderBusy) { event.preventDefault(); backToCart(); }
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...root.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.getClientRects().length > 0)
      // A radio group is one Tab stop: the checked radio, or the first one when none is checked.
      .filter((el) => {
        if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || el.checked) return true;
        const group = [...root.querySelectorAll<HTMLInputElement>('input[type=radio]')].filter((r) => r.name === el.name);
        return !group.some((r) => r.checked) && group[0] === el;
      });
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (event.shiftKey && (active === first || active === title.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  };
  const [showAllCities, setShowAllCities] = useState(false);
  const currency = cartItems[0]?.product.currency ?? 'BOB';
  const shipping = orderType === 'TAKEAWAY' && ship.active;
  const shipCity = shipping ? ship.cities.find((c) => c.code === ship.city) ?? null : null;
  const shipReady = !shipping || Boolean(shipCity && validShipDocument(ship.document));

  const quote = orderType === 'DELIVERY' ? currentDeliveryQuote : null;
  const total = quote ? quote.total : totalAmount + (shipCity?.price ?? 0);
  const cash = orderType === 'DELIVERY' && cashOnDeliveryAvailable && paymentChoice === 'CASH';
  const contactMissing = Boolean(orderType) && orderType !== 'DINE_IN' && !registrationSaved;

  return (
    <div className={orderStyles.checkoutOverlay}>
      <div className={orderStyles.checkoutPanel} role="dialog" aria-modal="true" aria-labelledby="checkout-title"
        ref={panel} onKeyDown={onPanelKeyDown}>
        <div className={orderStyles.checkoutForm}>
        <header className={orderStyles.checkoutHeader}>
          <button type="button" className={orderStyles.iconButton} aria-label="Volver a tu pedido" disabled={orderBusy}
            onClick={backToCart}><Icon name="back" /></button>
          <div>
            <h2 id="checkout-title" ref={title} tabIndex={-1}>Confirma tu pedido</h2>
            <p>{catalog.tenant.name}, {catalog.branch.name}</p>
          </div>
        </header>

        {/* ===============================================
            MODALIDADES
        ================================================ */}

        {tableContext && (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              Contexto verificado
            </p>
            <p className="mt-1 font-bold text-emerald-950">
              {tableContext.table.code}, {tableContext.table.name}
            </p>
            <p className="mt-1 text-sm text-emerald-800">
              El pedido se agregará a la sesión actual de esta mesa.
            </p>
          </div>
        )}

        {reservationPreorder && (
          <div className="mt-6 rounded-2xl border border-sky-200 bg-sky-50 p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-sky-700">
              Reserva verificada
            </p>
            <p className="mt-1 font-bold text-sky-950">
              {reservationPreorder.reservationCode},{" "}
              {reservationPreorder.table.code},{" "}
              {reservationPreorder.table.name}
            </p>
            <p className="mt-1 text-sm text-sky-800">
              El pedido quedará programado para la reserva y se vinculará a
              la mesa cuando el personal realice el check-in.
            </p>
          </div>
        )}

        <CheckoutModeSelector tenant={catalog.tenant.code} branch={catalog.branch.code} value={orderType} locked={Boolean(tableContext || reservationPreorder)}
          busy={orderBusy || cartBusy || registrationBusy}
          onChange={(mode) => {
            setOrderType(mode);
            setCheckoutError(null);
            if (mode === "DINE_IN" && !tableContext && !reservationPreorder) {
              void loadDiningTables().catch(() => undefined);
            }
          }} />

        {/* ===============================================
            FORMULARIO DINÁMICO DE FULFILLMENT
        ================================================ */}

        {orderType && (
          <div className={orderStyles.checkoutSection}>
            {orderType === "DINE_IN" && (
              <div>
                <p className="text-sm font-semibold">
                  {reservationPreorder
                    ? "Mesa reservada"
                    : tableContext
                      ? "Mesa identificada por QR"
                      : "Mesa (opcional)"}
                </p>

                {reservationPreorder ? (
                  <div className="mt-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="font-semibold text-zinc-950">
                          {reservationPreorder.table.name}
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">
                          {reservationPreorder.table.code},{" "}
                          {reservationPreorder.partySize} personas,{" "}
                          {formatOrderDateTime(
                            reservationPreorder.reservedFor,
                          )}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-sky-800">
                        Programado
                      </span>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={tableContext !== null}
                    onClick={openTableSelector}
                    className="mt-2 w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-left outline-none transition hover:border-zinc-950 focus-visible:border-zinc-950 focus-visible:ring-2 focus-visible:ring-zinc-950/20 disabled:cursor-default disabled:border-emerald-200 disabled:bg-emerald-50"
                  >
                    {selectedDiningTable ? (
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="font-semibold text-zinc-950">
                            {selectedDiningTable.name}
                          </p>

                          <p className="mt-1 text-xs text-zinc-500">
                            {selectedDiningTable.code}
                            {", "}
                            {selectedDiningTable.capacity} personas
                            {selectedDiningTable.zone
                              ? `, ${selectedDiningTable.zone}`
                              : ""}
                          </p>
                        </div>

                        <span className="text-sm font-semibold text-zinc-600">
                          {tableContext ? "Bloqueada" : "Cambiar"}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="font-semibold text-zinc-950">
                            Seleccionar mesa
                          </p>

                          <p className="mt-1 text-xs text-zinc-500">
                            Consulta las mesas disponibles o continúa sin
                            mesa
                          </p>
                        </div>

                        <span className="text-xl">→</span>
                      </div>
                    )}
                  </button>
                )}

                {tablesLoading && (
                  <p className="mt-2 text-xs text-zinc-500">
                    Consultando disponibilidad…
                  </p>
                )}

                {tablesError && (
                  <p className="mt-2 text-xs text-red-600">{tablesError}</p>
                )}

                {tableContext && (
                  <p className="mt-3 text-xs font-semibold text-emerald-700">
                    No necesitas seleccionar otra mesa. El QR mantiene este
                    pedido asociado a {tableContext.table.code}.
                  </p>
                )}

                {!reservationPreorder &&
                  !tableContext &&
                  !selectedDiningTable && (
                    <p className="mt-3 text-xs text-zinc-500">
                      Puedes confirmar el pedido sin seleccionar una mesa.
                      El personal podrá asignarla cuando llegues.
                    </p>
                  )}
              </div>
            )}

            {orderType === "TAKEAWAY" && !ship.active && (
              <div className={orderStyles.pickupNote}>
                Te avisamos cuando tu pedido esté listo para retirar.
              </div>
            )}

            {/* Design V5 UX v2 «Checkout, envío a otra ciudad v2» (fwQ6t): a city list to tap, how it arrives, and the ID card. */}
            {orderType === "TAKEAWAY" && ship.active && (
              <div className={orderStyles.shipFields}>
                <fieldset className={orderStyles.shipCities}>
                  <legend>¿A qué ciudad lo enviamos?</legend>
                  {(showAllCities ? ship.cities : ship.cities.slice(0, 4).concat(shipCity && !ship.cities.slice(0, 4).includes(shipCity) ? [shipCity] : [])).map((c) => (
                    <label key={c.code} className={orderStyles.shipCity}>
                      <input type="radio" name="shipCity" value={c.code} checked={ship.city === c.code} disabled={orderBusy}
                        onChange={() => { setShipChoice({ city: c.code }); setCheckoutError(null); }} />
                      <span className={orderStyles.shipCityText}><strong>{c.name}</strong><small>Llega en {c.eta}</small></span>
                      <span className={orderStyles.shipCityPrice}>{formatMoney(c.price, currency)}</span>
                    </label>
                  ))}
                  {!showAllCities && ship.cities.length > 4 && (
                    <button type="button" className={orderStyles.shipMore} onClick={() => setShowAllCities(true)}>
                      Ver {ship.cities.length - 4} {ship.cities.length - 4 === 1 ? 'ciudad' : 'ciudades'} más
                    </button>
                  )}
                </fieldset>
                {shipCity && (
                  <div id="shipPickup" className={orderStyles.shipSteps}>
                    <strong>Así llega tu pedido</strong>
                    <ol>
                      <li><b>La tienda lo despacha</b> Te avisamos con el número de guía. Desde ahí, llega en el plazo de tu ciudad.</li>
                      <li><b>Recoges con tu carnet</b> En la oficina de la empresa de encomiendas en {shipCity.name}.</li>
                    </ol>
                  </div>
                )}
                <label htmlFor="shipDocument">Carnet de identidad (CI)</label>
                <input id="shipDocument" value={ship.document} inputMode="text" autoComplete="off" placeholder="Ej.: 6543210 LP" disabled={orderBusy}
                  aria-invalid={Boolean(ship.document && !validShipDocument(ship.document))} aria-describedby="shipDocumentHelp"
                  onChange={(e) => setShipChoice({ document: e.target.value })} />
                <p id="shipDocumentHelp" className={orderStyles.shipHelp}>La empresa te lo pide al entregar. Escribe el nombre tal como aparece en tu carnet.</p>
              </div>
            )}

            {orderType === "PICKUP" && (
              <div className="space-y-4">
                <div>
                  <label htmlFor="scheduledFor">Fecha y hora de retiro</label>

                  <input
                    id="scheduledFor"
                    type="datetime-local"
                    min={getMinimumPickupDateTime()}
                    value={scheduledFor}
                    aria-invalid={Boolean(scheduledFor && scheduledForError)}
                    aria-describedby={scheduledFor && scheduledForError ? "scheduledFor-error" : undefined}
                    onChange={(event) =>
                      setScheduledFor(event.target.value)
                    }
                  />
                  {scheduledFor && scheduledForError && (
                    <p id="scheduledFor-error" role="status" className="mt-2 text-sm text-red-700">
                      {scheduledForError}
                    </p>
                  )}
                </div>
              </div>
            )}

            {orderType === "DELIVERY" && (
              <div className="space-y-4">

                <div className="relative">
                  <h3>Dirección de entrega</h3>
                  <label htmlFor="deliveryAddress">Dirección</label>

                  <div className={orderStyles.addressField}>
                  <input
                    id="deliveryAddress"
                    type="text"
                    value={deliveryAddress}
                    onChange={(event) =>
                      handleDeliveryAddressChange(event.target.value)
                    }
                    placeholder="Ej.: Av. Banzer 100"
                    autoComplete="off"
                    aria-autocomplete="list"
                    aria-controls="deliveryAddressSuggestions"
                    aria-expanded={
                      deliveryAddressSuggestions.length > 0 &&
                      selectedDeliveryAddress === null
                    }
                    disabled={deliveryAddressResolving || orderBusy}
                  />

                  <button type="button"
                    onClick={() => { setDeliveryAddressSuggestions([]); setDeliveryMapOpen(true); }}
                    disabled={deliveryAddressResolving || orderBusy}
                    className={orderStyles.addressMapButton} aria-label="Elegir en el mapa">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg><span>Mapa</span>
                  </button>
                  </div>

                  {deliveryAddressSearching && (
                    <p className="mt-2 text-xs text-zinc-500">
                      Buscando direcciones...
                    </p>
                  )}

                  {deliveryAddressError && (
                    <p
                      role="alert"
                      className="mt-2 text-sm text-red-700"
                    >
                      {deliveryAddressError}
                    </p>
                  )}

                  {deliveryAddressSuggestions.length > 0 &&
                    selectedDeliveryAddress === null && (
                      <div
                        id="deliveryAddressSuggestions"
                        role="listbox"
                        className="absolute left-0 right-0 z-20 mt-2 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl"
                      >
                        <div className="max-h-64 overflow-y-auto">
                          {deliveryAddressSuggestions.map((suggestion) => (
                            <button
                              key={suggestion.placeId}
                              type="button"
                              role="option"
                              aria-selected={false}
                              disabled={deliveryAddressResolving}
                              onClick={() =>
                                void selectDeliveryAddressSuggestion(
                                  suggestion,
                                )
                              }
                              className="block w-full border-b border-zinc-100 px-4 py-3 text-left transition last:border-b-0 hover:bg-zinc-50 disabled:cursor-wait disabled:opacity-60"
                            >
                              <span className="block text-sm font-semibold text-zinc-950">
                                {suggestion.mainText || suggestion.text}
                              </span>

                              {suggestion.secondaryText && (
                                <span className="mt-1 block text-xs text-zinc-500">
                                  {suggestion.secondaryText}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>

                        <div className="flex justify-end border-t border-zinc-100 bg-white px-3 py-2">
                          <span
                            translate="no"
                            className="whitespace-nowrap text-xs font-normal text-[#5E5E5E]"
                          >
                            Google Maps
                          </span>
                        </div>
                      </div>
                    )}

                  {deliveryAddressResolving && (
                    <p className="mt-2 text-xs text-zinc-500">
                      Verificando ubicación...
                    </p>
                  )}

                  {/* Only when it says something the field does not: a point on the map, an approximate spot or another address. */}
                  {selectedDeliveryAddress && (selectedDeliveryAddress.selectedOnMap || selectedDeliveryAddress.requiresMapConfirmation || selectedDeliveryAddress.formattedAddress.trim() !== deliveryAddress.trim()) && (
                    <div className={orderStyles.addressFound}>
                      <p>
                        {selectedDeliveryAddress.selectedOnMap ? 'Punto elegido en el mapa' : selectedDeliveryAddress.requiresMapConfirmation ? 'Ubicación aproximada: ajusta el punto' : 'Ubicación encontrada'}
                      </p>

                      <p>
                        {selectedDeliveryAddress.formattedAddress}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {orderType === 'DELIVERY' && <DeliveryQuoteSummary
              quote={currentDeliveryQuote} busy={deliveryQuoteBusy || deliveryAddressResolving}
              contactMissing={Boolean(selectedDeliveryAddress && !selectedDeliveryAddress.requiresMapConfirmation) && !(customerName.trim() && customerPhone.trim())}
              waiting={!checkoutFulfillmentValid || !selectedDeliveryAddress || Boolean(selectedDeliveryAddress.requiresMapConfirmation)}
            />}

            {/* ===========================================
                NOTA OPCIONAL PARA TODAS LAS MODALIDADES
            ============================================ */}

            <div className="mt-4">
              <label htmlFor="customerNotes">
                {orderType === "DELIVERY" ? (isRestaurant(catalog.tenant.businessCategory) ? "Referencia o indicaciones (opcional)" : "Referencia (opcional)") : "Nota (opcional)"}
              </label>

              <textarea
                id="customerNotes"
                value={customerNotes}
                onChange={(event) => setCustomerNotes(event.target.value)}
                placeholder={orderType === "DELIVERY" ? (isRestaurant(catalog.tenant.businessCategory) ? "Ej.: portón negro, sin picante" : "Ej.: casa blanca, portón negro") : isRestaurant(catalog.tenant.businessCategory) ? "Ej.: sin picante" : "Ej.: es para regalo"}
                rows={1}
                className={orderStyles.checkoutNotes}
              />
            </div>
          </div>
        )}

        {orderType && orderType !== 'DINE_IN' && <CheckoutContact name={customerName} phone={customerPhone}
          mode={contactMode} onMode={mode => {markContactEdited(); setContactMode(mode); setRegistrationPin(''); setCustomerName(''); setRegistrationError(null); setEditingContact(false);}}
          editing={editingContact} onEdit={() => {setEditingContact(true); setRegistrationPin(''); setRegistrationError(null);}}
          onCancelEdit={() => {setCustomerName(checkoutProfile?.fullName ?? ''); setEditingContact(false); setRegistrationPin(''); setRegistrationError(null);}}
          onSaveEdit={() => void saveCheckoutRegistration()}
          onName={value => {markContactEdited(); setCustomerName(value);}}
          onPhone={value => {markContactEdited(); if(checkoutProfile){setCustomerName(''); setCheckoutProfile(null); setEditingContact(false);} setCustomerPhone(value); setRegistrationPin('');}}
          disabled={orderBusy || registrationBusy || registrationLoading} pin={registrationPin} onPin={setRegistrationPin}
          resume guest={guestCheckout} account={sameProfilePhone && Boolean(checkoutProfile?.fastpayAccount)}
          saved={registrationSaved} samePhone={sameProfilePhone} saving={registrationBusy} error={registrationError}
          pending={!editingContact && registrationReady && !registrationSaved && !registrationLoading && !registrationBusy && !registrationError}
          message={registrationMessage} retryDisabled={!registrationReady || registrationLoading || !registrationEnabled}
          onRetry={() => void saveCheckoutRegistration()}/>}
        {orderType && orderType !== 'DINE_IN' && <StorePromotionsOptIn store={catalog.tenant.name} disabled={orderBusy} />}

        {/* "¿Cómo pagas?": QR, or cash on delivery when the store accepts it. */}
        {orderType && orderType !== 'DINE_IN' && <fieldset className={orderStyles.checkoutPayment}>
          <legend>¿Cómo pagas?</legend>
          <div className={orderStyles.optionGrid}>
          <label className={`${orderStyles.payOption} ${!(orderType === 'DELIVERY' && cashOnDeliveryAvailable) || paymentChoice === 'QR' ? orderStyles.payOptionSelected : ''}`}>
            <Icon name="qr" size={22} />
            <span><strong>Pago QR</strong><small>Con la app de tu banco</small></span>
            <input type="radio" name="payment-choice" checked={!(orderType === 'DELIVERY' && cashOnDeliveryAvailable) || paymentChoice === 'QR'} onChange={() => setPaymentChoice('QR')} />
          </label>
          {orderType === 'DELIVERY' && cashOnDeliveryAvailable && <label className={`${orderStyles.payOption} ${paymentChoice === 'CASH' ? orderStyles.payOptionSelected : ''}`}>
            <Icon name="cash" size={22} />
            <span><strong>Efectivo al recibir</strong><small>Monto exacto si puedes</small></span>
            <input type="radio" name="payment-choice" checked={paymentChoice === 'CASH'} onChange={() => setPaymentChoice('CASH')} />
          </label>}
          </div>
          {shipping && <p className={orderStyles.shipHelp}>Los envíos a otra ciudad se pagan antes de despachar, con QR.</p>}
          {/* Design V6 `Checkout, envío con el delivery de la tienda` (wHyvG). */}
          {orderType === 'DELIVERY' && storeDelivery && <p className={orderStyles.shipHelp}>La tienda lo envía con su propio delivery. Se paga con QR antes de que salga; no hay pago en efectivo.</p>}
        </fieldset>}
        </div>

        <section className={orderStyles.checkoutSummary} aria-labelledby="checkout-summary-title">
          <header><h3 id="checkout-summary-title">Tu pedido</h3>
            <button type="button" className={orderStyles.contactSignIn} aria-label="Cambiar los productos" disabled={orderBusy} onClick={backToCart}>Cambiar</button></header>
          <ul className={orderStyles.checkoutItems}>
            {cartItems.map(({ product, quantity, lineTotal }) => <li key={product.id}>
              <ProductPhoto compact product={product} />
              <span><strong>{product.variantSize ? product.name.replace(/\s*\([^()]*\)$/u, '') : product.name}</strong>
                <small>{quantity} {quantity === 1 ? 'unidad' : 'unidades'}{product.variantSize ? `, ${product.variantColor ? `${product.variantColor}, ` : ''}talla ${product.variantSize}` : product.riceChoice ? (product.riceChoice === 'WHITE' ? ', con arroz blanco' : ', con arroz chaufa') : ''}</small></span>
              <b>{formatMoney(lineTotal ?? product.price * quantity, product.currency)}</b>
            </li>)}
          </ul>
          <dl className={orderStyles.checkoutTotals}>
            <div><dt>Productos</dt><dd>{formatMoney(quote ? quote.subtotal : totalAmount, currency)}</dd></div>
            {quote && quote.discountTotal > 0 && <div><dt>Descuento</dt><dd>−{formatMoney(quote.discountTotal, currency)}</dd></div>}
            {orderType === 'DELIVERY' && <div><dt>Envío</dt><dd className={quote ? undefined : orderStyles.summaryNote}>{quote ? formatMoney(quote.deliveryFee, currency) : 'Se calcula con tu dirección'}</dd></div>}
            {shipping && <div><dt>{shipCity ? `Envío a ${shipCity.name}` : 'Envío'}</dt><dd className={shipCity ? undefined : orderStyles.summaryNote}>{shipCity ? formatMoney(shipCity.price, currency) : 'Elige la ciudad'}</dd></div>}
            <div className={orderStyles.checkoutGrandTotal}><dt>Total</dt><dd>{formatMoney(total, currency)}</dd></div>
          </dl>
        </section>

        <div className={orderStyles.checkoutFooter}>
          {checkoutError && <p role="alert" className={orderStyles.checkoutAlert}>{checkoutError}</p>}
          {!orderType && <p className={orderStyles.checkoutHint}>Elige cómo recibes tu pedido.</p>}
          {contactMissing && <p className={orderStyles.checkoutHint}>{guestCheckout ? 'Completa tu nombre y celular para continuar.' : 'Completa y verifica tus datos para continuar.'}</p>}
          {sauceSummary.missing > 0 && <button type="button" className={orderStyles.secondary} onClick={showSauces}>Elegir mis {sauceSummary.missing} salsas incluidas pendientes</button>}
          <button
            type="button"
            disabled={
              !orderType ||
              !checkoutFulfillmentValid ||
              (orderType !== 'DINE_IN' && !registrationSaved) ||
              !cartReady || draftRestoring || cartItems.length === 0 || sauceSummary.missing > 0 ||
              deliveryQuoteBusy ||
              (orderType === "DELIVERY" && !currentDeliveryQuote) ||
              !shipReady ||
              cartBusy ||
              orderBusy ||
              deliveryAddressResolving
            }
            onClick={() => void submitOrder()}
            className={`${orderStyles.primary} ${orderStyles.splitButton}`}
          >
            <span>{deliveryAddressResolving
              ? "Validando dirección…"
              : orderBusy
                ? "Creando pedido…"
                : orderType === 'DINE_IN' || cash
                  ? 'Confirmar pedido'
                  : 'Pagar con QR'}</span>
            <span>{formatMoney(total, currency)}</span>
          </button>
          {orderType && orderType !== 'DINE_IN' && !contactMissing && !checkoutError && (orderType !== 'DELIVERY' || quote) && <p className={orderStyles.checkoutHint}>{cash ? `Pagas ${formatMoney(total, currency)} al recibir.` : 'No se cobra nada hasta que pagues el QR.'}</p>}
        </div>
      </div>
    </div>
  );
}

/** CRM stage 2 (Pencil fastpay-app.pen g8nzin): unticked, per store, only while promotions are on. */
function StorePromotionsOptIn({ store, disabled }: { store: string; disabled: boolean }) {
  const promotions = useStorePromotions();
  if (!promotions.enabled) return null;
  return (
    <div className={orderStyles.promoOptIn}>
      <label>
        <input type="checkbox" checked={promotions.accepted} disabled={disabled}
          onChange={(e) => setStorePromotionsAccepted(e.target.checked)} aria-describedby="store-promotions-help" />
        <span>Quiero recibir promociones de {store} por WhatsApp.</span>
      </label>
      <p id="store-promotions-help">Opcional. Puedes darte de baja cuando quieras respondiendo BAJA.</p>
    </div>
  );
}
