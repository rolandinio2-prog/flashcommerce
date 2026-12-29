"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";

import { getShipment } from "../../../lib/flash-api";
import OrderConfirmation from "./order-confirmation";
import { orderMoney } from "./order-product-card";
import orderStyles from "./order-design.module.css";
import { getCustomerOrderStatusLabel, getCustomerOrderStatusMessage, getCustomerPaymentStatusLabel } from "./customer-order-labels";
import { useOrderTracking } from "./order-tracking-context";

const QrPaymentPanel = dynamic(() => import("./qr-payment-panel"));

/** The placed order: payment (QR or cash), tracking, delivery map and actions. Moved unchanged out of FlashMenuClient (composition phase 6d). */
export default function OrderTrackingModal() {
  const {
    activeQrAvailable,
    activeTrackingToken,
    beginAdditionalOrder,
    canGenerateQr,
    cashOnDeliveryAvailable,
    catalog,
    completedOrder,
    deliveryLocation,
    deliveryLocationError,
    deliveryPod,
    deliveryPodError,
    finalizeOrderTracking,
    formatOrderDateTime,
    getCustomerDeliveryStatusLabel,
    orderAccessMessage,
    orderPayment,
    paymentBusy,
    paymentChoice,
    paymentError,
    paymentExpired,
    paymentPaid,
    prepareCashPayment,
    prepareQrPayment,
    qrContact,
    setOrderModalOpen,
    setOrderPayment,
    setQrContact,
    shareOrderAccess,
    tableContext,
  } = useOrderTracking();

  // A courier order is stored as a takeaway, and its price can be 0: only the shipment itself tells them apart.
  const [courier, setCourier] = useState<string | null>(null);
  const takeawayToken = completedOrder?.orderType === "TAKEAWAY" ? completedOrder.trackingToken : null;
  useEffect(() => {
    if (!takeawayToken) return;
    const controller = new AbortController();
    getShipment(takeawayToken, controller.signal).then(({ shipment }) => { if (shipment) setCourier(takeawayToken); }, () => undefined);
    return () => controller.abort();
  }, [takeawayToken]);

  // FlashMenuClient renders this only with a placed order.
  if (!completedOrder) return null;

  return (
    <OrderConfirmation key={completedOrder.trackingToken} order={completedOrder} delivery={deliveryLocation} paymentPaid={paymentPaid}
      storeName={catalog.tenant.name} businessCategory={catalog.tenant.businessCategory}
      awaitingQr={!paymentPaid && completedOrder.paymentStatus !== "NOT_REQUIRED" && orderPayment?.provider !== 'DRIVER_COD'
        && !(paymentChoice === 'CASH' && (paymentBusy || completedOrder.orderType === 'DELIVERY' && cashOnDeliveryAvailable && !orderPayment))
        && completedOrder.status !== "COMPLETED" && completedOrder.status !== "CANCELLED"}
      payment={<>{orderPayment?.provider === 'DRIVER_COD' && (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-left" data-payment="cash-on-delivery">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Efectivo al recibir</p>
            <p className="mt-1 text-lg font-black text-emerald-950">
              {orderPayment.status === 'PAID' ? 'Pago en efectivo recibido' : `Paga ${orderMoney(orderPayment.amount, orderPayment.currency)} al repartidor`}
            </p>
            {orderPayment.status !== 'PAID' && <p className="mt-1 text-sm text-emerald-900">Tu pedido ya está confirmado. Ten el monto a mano cuando llegue tu pedido; el repartidor te da cambio.</p>}
          </div>
        )}
        {paymentBusy && paymentChoice === 'CASH' && !orderPayment && (
          <div className="mt-6 rounded-2xl border border-zinc-200 bg-zinc-50 p-5 text-center text-sm font-semibold text-zinc-600">Registrando tu pago en efectivo…</div>
        )}
        {completedOrder.paymentStatus !== "NOT_REQUIRED" && orderPayment?.provider !== 'DRIVER_COD' && !(paymentBusy && paymentChoice === 'CASH' && !orderPayment) && (<>
          {completedOrder.deliveryRelationship?.mode === "JOINED_EXISTING" && (
            <p className={orderStyles.paymentNote} data-delivery-relationship="JOINED_EXISTING">
              <strong>Entrega conjunta.</strong> Tu nuevo pedido va con tu pedido anterior; el repartidor sale cuando todo esté listo.
            </p>
          )}
          {completedOrder.deliveryRelationship?.mode === "SEPARATE_DELIVERY" && (
            <p className={orderStyles.paymentNote} data-delivery-relationship="SEPARATE_DELIVERY">
              <strong>Entrega separada.</strong> Este pedido tiene su propia entrega, aparte de la anterior.
            </p>
          )}
          {paymentPaid ? <>
            <p className={orderStyles.paymentNote}><strong>Pago verificado.</strong> El pedido ya puede pasar a preparación.</p>
            {((completedOrder.orderType === "DINE_IN" && tableContext) || completedOrder.orderType === "DELIVERY") && (
              <button type="button" onClick={beginAdditionalOrder} className={orderStyles.secondary}>Hacer pedido adicional</button>
            )}
          </> : <QrPaymentPanel
            payment={orderPayment} amount={completedOrder.totals.total} currency={completedOrder.currency}
            busy={paymentBusy} active={activeQrAvailable && Boolean(orderPayment?.qrPayload)} expired={paymentExpired} canGenerate={canGenerateQr}
            needsPhone={!completedOrder.fulfillment.customerPhone?.trim()}
            phone={qrContact?.token === completedOrder.trackingToken ? qrContact.phone : ''}
            onPhone={(phone) => setQrContact({ token: completedOrder.trackingToken, phone })}
            onGenerate={() => void prepareQrPayment(completedOrder.trackingToken)}
            cashAvailable={completedOrder.orderType === "DELIVERY" && cashOnDeliveryAvailable}
            onCash={() => void prepareCashPayment(completedOrder.trackingToken)}
            needsReview={!paymentBusy && !activeQrAvailable && !canGenerateQr}
            error={paymentError}
            onExpire={() => setOrderPayment((p) => (p ? { ...p } : p))} />}
        </>)}</>}
      summary={<div className="mt-6 rounded-2xl bg-zinc-50 p-5 text-left">
          <div className="flex justify-between">
            <span className="text-zinc-500">Modalidad</span>

            <span className="font-semibold">
              {completedOrder.orderType === "DINE_IN" && "En el local"}

              {completedOrder.orderType === "TAKEAWAY" && (completedOrder.totals.deliveryFee > 0 || courier === completedOrder.trackingToken ? "Envío a otra ciudad" : "Retiro en la tienda")}

              {completedOrder.orderType === "PICKUP" && "Retiro programado"}

              {completedOrder.orderType === "DELIVERY" && "Envío a domicilio"}
            </span>
          </div>

          {completedOrder.reservation && (
            <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3">
              <div className="flex justify-between gap-4">
                <span className="text-sky-700">Reserva</span>
                <span className="text-right font-semibold text-sky-950">
                  {completedOrder.reservation.reservationCode}
                </span>
              </div>
              <div className="mt-2 flex justify-between gap-4">
                <span className="text-sky-700">Programado para</span>
                <span className="text-right font-semibold text-sky-950">
                  {formatOrderDateTime(
                    completedOrder.reservation.reservedFor,
                  )}
                </span>
              </div>
              <p className="mt-2 text-xs text-sky-800">
                La mesa se ocupará cuando el personal registre tu llegada.
              </p>
            </div>
          )}

          {/* ===========================================
                FULFILLMENT DEL PEDIDO
            ============================================ */}

          {completedOrder.orderType === "DINE_IN" && (
            <div className="mt-3 flex justify-between gap-4">
              <span className="text-zinc-500">Mesa</span>

              <span className="text-right font-semibold">
                {completedOrder.fulfillment.tableCode ||
                  "Sin mesa asignada"}
              </span>
            </div>
          )}

          {completedOrder.orderType === "PICKUP" &&
            completedOrder.fulfillment.scheduledFor && (
              <div className="mt-3 flex justify-between gap-4">
                <span className="text-zinc-500">Retiro</span>

                <span className="text-right font-semibold">
                  {formatOrderDateTime(
                    completedOrder.fulfillment.scheduledFor,
                  )}
                </span>
              </div>
            )}

          {(completedOrder.orderType === "TAKEAWAY" || completedOrder.orderType === "PICKUP" ||
            completedOrder.orderType === "DELIVERY") &&
            completedOrder.fulfillment.customerName && (
              <div className="mt-3 flex justify-between gap-4">
                <span className="text-zinc-500">Cliente</span>

                <span className="text-right font-semibold">
                  {completedOrder.fulfillment.customerName}
                </span>
              </div>
            )}

          {(completedOrder.orderType === "TAKEAWAY" || completedOrder.orderType === "PICKUP" ||
            completedOrder.orderType === "DELIVERY") &&
            completedOrder.fulfillment.customerPhone && (
              <div className="mt-3 flex justify-between gap-4">
                <span className="text-zinc-500">Teléfono</span>

                <span className="text-right font-semibold">
                  {completedOrder.fulfillment.customerPhone}
                </span>
              </div>
            )}

          {completedOrder.orderType === "DELIVERY" &&
            completedOrder.fulfillment.deliveryAddress && (
              <div className="mt-3">
                <p className="text-zinc-500">Dirección</p>

                <p className="mt-1 font-semibold">
                  {completedOrder.fulfillment.deliveryAddress}
                </p>
              </div>
            )}

          

          

          
          {completedOrder.fulfillment.customerNotes && (
            <div className="mt-3">
              <p className="text-zinc-500">Nota</p>

              <p className="mt-1 text-sm font-medium">
                {completedOrder.fulfillment.customerNotes}
              </p>
            </div>
          )}

          <div className="mt-3 flex justify-between gap-4">
            <span className="text-zinc-500">Estado</span>

            <span className="text-right font-semibold">
              {getCustomerOrderStatusLabel(completedOrder.status)}
            </span>
          </div>

          <div className="mt-3 flex justify-between gap-4">
            <span className="text-zinc-500">Pago</span>

            <span className="text-right font-semibold">
              {getCustomerPaymentStatusLabel(completedOrder.paymentStatus)}
            </span>
          </div>

          {/* ===========================================
                MENSAJE AMIGABLE DEL ESTADO ACTUAL
            ============================================ */}

          <p className="mt-3 text-sm text-zinc-600">
            {getCustomerOrderStatusMessage(
              completedOrder.status,
              completedOrder.paymentStatus,
            )}
          </p>

          <div className="mt-4 border-t pt-3">
            <h3 className="font-bold">Productos</h3>
            <ul className="mt-2 space-y-2" aria-label="Productos del pedido">
              {completedOrder.items.map((item,index)=><li key={index} className="flex justify-between gap-3"><span>{item.quantity} × {item.product.name}</span><strong className="shrink-0">{orderMoney(item.lineTotal,completedOrder.currency)}</strong></li>)}
            </ul>
            <div className="mt-4 flex justify-between gap-3"><span>Subtotal de productos</span><strong>{orderMoney(completedOrder.totals.subtotal,completedOrder.currency)}</strong></div>
            {completedOrder.totals.discountTotal>0 && <div className="mt-2 flex justify-between gap-3"><span>Descuento</span><strong>−{orderMoney(completedOrder.totals.discountTotal,completedOrder.currency)}</strong></div>}
            {(completedOrder.orderType==='DELIVERY'||completedOrder.totals.deliveryFee>0) && <div className="mt-2 flex justify-between gap-3"><span>Envío</span><strong>{orderMoney(completedOrder.totals.deliveryFee,completedOrder.currency)}</strong></div>}
            <div className="mt-3 flex justify-between gap-3 border-t pt-3"><span className="font-bold">Total general</span><strong className="text-lg text-red-600">{orderMoney(completedOrder.totals.total,completedOrder.currency)}</strong></div>
          </div>
        </div>}
      tracking={<>{completedOrder.orderType === "DELIVERY" && (
            <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-sky-700">
                    Seguimiento del repartidor
                  </p>

                  <p className="mt-1 font-bold text-sky-950">
                    {deliveryLocation
                      ? getCustomerDeliveryStatusLabel(
                          deliveryLocation.delivery.status,
                        )
                      : "Consultando delivery…"}
                  </p>
                </div>

                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-sky-800">
                  Cada 10 s
                </span>
              </div>

              {deliveryLocation?.location ? (
                <div className="mt-4 rounded-xl bg-white p-3 text-sm">
                  {deliveryLocation.route ? (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-xs text-zinc-500">
                          Distancia
                        </p>
                        <p className="font-bold text-sky-950">
                          {(deliveryLocation.route.distanceMeters / 1000).toFixed(
                            1,
                          )}{" "}
                          km
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-zinc-500">
                          Tiempo estimado
                        </p>
                        <p className="font-bold text-sky-950">
                          {Math.max(
                            1,
                            Math.round(
                              deliveryLocation.route.durationSeconds / 60,
                            ),
                          )}{" "}
                          min
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <p className="mt-3 border-t pt-2 text-xs text-zinc-500">
                    Ultima ubicacion: {formatOrderDateTime(
                      deliveryLocation.location.capturedAt,
                    )}
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-sm text-sky-800">
                  {deliveryLocation
                    ? "La ubicacion del repartidor aun no esta disponible."
                    : "Consultando la ubicación del repartidor…"}
                </p>
              )}

              {deliveryLocationError && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  No se pudo actualizar la ubicacion:{" "}
                  {deliveryLocationError}
                </p>
              )}

              {activeTrackingToken ? (
                <Link
                  href={`/track/${encodeURIComponent(
                    activeTrackingToken,
                  )}`}
                  className="mt-4 flex w-full justify-center rounded-xl bg-sky-700 px-4 py-3 text-sm font-black text-white"
                >
                  Abrir mapa de seguimiento
                </Link>
              ) : null}
            </div>
          )}</>}
      attention={completedOrder.replayed === "CHANGED" || completedOrder.orderType==='DELIVERY' && deliveryLocation?.delivery.status==='ARRIVED' && (deliveryPod?.pod.status==='ACTIVE'||deliveryPodError) ? <>{completedOrder.replayed === "CHANGED" && (
            <p role="status" className={orderStyles.paymentNote}>
              <strong>Este pedido ya se había creado.</strong> Tiene los datos de tu primer intento, no los últimos cambios. Revísalos en «Ver resumen» y, si algo no está bien, escribe a la tienda.
            </p>
          )}{completedOrder.orderType === "DELIVERY" &&
            deliveryLocation?.delivery.status === "ARRIVED" &&
            deliveryPod?.pod.status === "ACTIVE" && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Código de entrega
                </p>

                <p className="mt-2 text-center font-mono text-4xl font-black tracking-[0.35em] text-emerald-950">
                  {deliveryPod.pod.code}
                </p>

                <p className="mt-2 text-sm text-emerald-800">
                  Indica este código al repartidor solamente cuando recibas tu pedido.
                </p>
              </div>
            )}
{completedOrder.orderType === "DELIVERY" &&
            deliveryLocation?.delivery.status === "ARRIVED" &&
            deliveryPodError && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                No se pudo obtener el código de entrega:{" "}
                {deliveryPodError}
              </p>
            )}</> : null}
      accessMessage={orderAccessMessage}
      onShare={()=>{void shareOrderAccess(completedOrder);}}
      onClose={()=>{if(completedOrder.status==='COMPLETED'||completedOrder.status==='CANCELLED'){finalizeOrderTracking();return;}setOrderModalOpen(false);}}
    />
  );
}
