"use client";
import { useState } from 'react';
import type { ReceiptPaper, SaleReceipt } from '../../lib/flash-api';
import { formatMoney } from '../../lib/money';
import { branchLabel, initials, ORIGIN, PAYMENT, placeLabel, refundItems } from './sale-receipt-text';
import s from './sale-receipt-document.module.css';

function Logo({ store }: { store: SaleReceipt['store'] }) {
  const [broken, setBroken] = useState(false);
  return <div className={s.logo}>{store.logoUrl && !broken ? <img src={store.logoUrl} alt="" onError={() => setBroken(true)} /> : initials(store.name)}</div>;
}

const NoInvoice = () => <strong>Este documento no es una factura.</strong>;
const Line = ({ label, value, className = '' }: { label: string; value: string; className?: string }) => <div className={`${s.line} ${className}`}><span>{label}</span><span>{value}</span></div>;

function Refund({ receipt }: { receipt: SaleReceipt }) {
  const { refund } = receipt;
  if (!refund) return receipt.cancelled ? <div className={s.refund}><div className={s.line}><span>Pedido cancelado</span></div><p>Falta devolver el pago.</p></div> : null;
  const detail = [refund.date, refundItems(refund)].filter(Boolean).join(', ');
  return <div className={s.refund}>
    <Line label="Devuelto" value={formatMoney(refund.amount)} />
    {detail && <p>{detail}</p>}
    <Line label="Total después de la devolución" value={formatMoney(refund.remaining)} />
  </div>;
}

/** The document itself, for the 80 mm roll or a letter page. */
export function SaleReceiptDocument({ receipt, paper, className = '', pending = 'El número sale al imprimir' }: { receipt: SaleReceipt; paper: ReceiptPaper; className?: string; pending?: string }) {
  const { store, sale, customer } = receipt;
  const number = receipt.number ? `N.º ${receipt.number}` : pending;
  const place = placeLabel(sale);
  const payment = PAYMENT[sale.payment] ?? sale.payment;
  const legalName = store.legalName ? <p>{store.legalName}</p> : <p className={s.missing}>Falta la razón social</p>;
  const taxId = store.taxId ? <p>NIT {store.taxId}</p> : <p className={s.missing}>Falta el NIT</p>;
  const sums: [string, string][] = [];
  if (sale.discount > 0 || sale.deliveryFee > 0 || paper === 'LETTER') {
    if (sale.items.length) sums.push(['Productos', formatMoney(sale.subtotal)]);
    if (sale.discount > 0) sums.push(['Descuento', `-${formatMoney(sale.discount)}`]);
    if (sale.deliveryFee > 0) sums.push(['Envío', formatMoney(sale.deliveryFee)]);
  }
  const cash: [string, string][] = sale.payment === 'CASH' && sale.received !== null ? [['Recibido', formatMoney(sale.received)], ['Cambio', formatMoney(sale.change ?? 0)]] : [];

  if (paper === 'LETTER') return <div className={`${s.letter} ${className}`}>
    <div className={s.letterHead}>
      <div className={s.letterStore}><Logo store={store} /><div>
        <p className={s.name}>{store.name}</p>{legalName}{taxId}<p>{branchLabel(store.branchName)}</p>
        {store.address && <p>{store.address}</p>}{store.phone && <p>Teléfono {store.phone}</p>}
      </div></div>
      <div className={s.letterDoc}><p className={s.title}>Comprobante de venta</p><p className={receipt.number ? s.number : undefined}>{number}</p><p>{sale.paidAt}</p></div>
    </div>
    <dl className={s.facts}>
      {([['Cliente', customer.name || 'Sin datos'], ['CI o NIT', customer.document || 'Sin datos'], ['Pedido', `#${sale.orderNumber}`], ['Origen', ORIGIN[sale.origin] ?? sale.origin], ['Entrega', place], ['Pago', payment]] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    {sale.items.length > 0 && <table><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio</th><th>Subtotal</th></tr></thead>
      <tbody>{sale.items.map((item, i) => <tr key={i}><td>{item.name}</td><td>{item.quantity}</td><td>{formatMoney(item.unitPrice)}</td><td>{formatMoney(item.total)}</td></tr>)}</tbody></table>}
    <div className={s.sums}><p>{sale.totalInWords}</p><div className={s.sum}>
      {sums.map(([label, value]) => <Line key={label} label={label} value={value} />)}<hr />
      <Line label="Total" value={formatMoney(sale.total)} className={s.total} />
      {cash.map(([label, value]) => <Line key={label} label={label} value={value} />)}
      <Refund receipt={receipt} />
    </div></div>
    <div className={s.foot}><NoInvoice />{store.footer && <p>{store.footer}</p>}</div>
  </div>;

  const facts: [string, string | null][] = [['Fecha', sale.paidAt], ['Pedido', `#${sale.orderNumber}`], ['Vendió', sale.seller && `${sale.seller}.`], ['Entrega', place], ['Cliente', customer.name], ['CI o NIT', customer.document]];
  return <div className={`${s.roll} ${className}`}>
    <div className={s.head}><Logo store={store} /><p className={s.name}>{store.name}</p>{legalName}{taxId}<p>{branchLabel(store.branchName)}</p>
      {store.address && <p>{store.address}</p>}{store.phone && <p>Teléfono {store.phone}</p>}</div>
    <hr />
    <div className={s.head}><p className={s.title}>Comprobante de venta</p><p className={receipt.number ? s.number : undefined}>{number}</p></div>
    <hr />
    {facts.map(([label, value]) => value && <Line key={label} label={label} value={value} />)}
    <hr />
    {sale.items.map((item, i) => <div key={i} className={s.item}><strong>{item.name}</strong><Line label={`${item.quantity} x ${formatMoney(item.unitPrice)}`} value={formatMoney(item.total)} /></div>)}
    {sale.items.length > 0 && <hr />}
    {sums.map(([label, value]) => <Line key={label} label={label} value={value} />)}
    <Line label="Total" value={formatMoney(sale.total)} className={s.total} />
    <p className={s.words}>{sale.totalInWords}</p>
    <Line label="Pago" value={payment} />
    {cash.map(([label, value]) => <Line key={label} label={label} value={value} />)}
    <Refund receipt={receipt} />
    <hr />
    <div className={s.foot}><NoInvoice />{store.footer && <p>{store.footer}</p>}</div>
  </div>;
}
