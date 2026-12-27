import type { SaleReceipt } from '../../lib/flash-api';
import { formatMoney } from '../../lib/money';
import { PDF_HEIGHT, PDF_WIDTH, PdfDocument, wrapText } from '../../lib/receipt-pdf';
import { branchLabel, initials, ORIGIN, PAYMENT, placeLabel, refundItems } from './sale-receipt-text';

const M = 56;
const RIGHT = PDF_WIDTH - M;
const PRICE = RIGHT - 146;
const QUANTITY = PRICE - 146;

/** The logo in black and white; without it (or if it does not load) the initials of the store. */
async function logo(url: string | null): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  if (!url) return null;
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.filter = 'grayscale(1)';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.9));
    return blob && { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } catch { return null; }
}

/** Letter page of the receipt (design/web/fastpay-web.pen: aJ56c). */
export async function saleReceiptPdf(receipt: SaleReceipt): Promise<Uint8Array<ArrayBuffer>> {
  const { store, sale, customer, refund } = receipt;
  const pdf = new PdfDocument();
  const image = await logo(store.logoUrl);
  if (image) pdf.jpeg(image.bytes, image, M, M, 64);
  else { pdf.box(M, M, 64, 64, true); pdf.text(initials(store.name), M + 32, M + 40, 22, { bold: true, center: true, white: true }); }

  let y = M + 18;
  for (const line of wrapText(store.name, 20, 350, true)) { pdf.text(line, M + 80, y, 20, { bold: true }); y += 24; }
  y -= 4;
  for (const value of [store.legalName, store.taxId && `NIT ${store.taxId}`, branchLabel(store.branchName), store.address, store.phone && `Teléfono ${store.phone}`])
    for (const line of value ? wrapText(value, 13, 350) : []) { pdf.text(line, M + 80, y, 13); y += 20; }
  pdf.text('Comprobante de venta', RIGHT, M + 18, 20, { bold: true, right: true });
  pdf.text(`N.º ${receipt.number}`, RIGHT, M + 46, 16, { bold: true, right: true });
  pdf.text(sale.paidAt, RIGHT, M + 68, 13, { right: true });
  y = Math.max(y, M + 90) + 12;

  const facts = [[['Cliente', customer.name], ['CI o NIT', customer.document]], [['Pedido', `#${sale.orderNumber}`], ['Origen', ORIGIN[sale.origin] ?? sale.origin]], [['Entrega', placeLabel(sale)], ['Pago', PAYMENT[sale.payment] ?? sale.payment]]]
    .map(column => column.map(([label, value]) => ({ label: label!, lines: wrapText(value || 'Sin datos', 14, 200, true) })));
  const heights = [0, 1].map(row => 20 + 18 * Math.max(...facts.map(column => column[row].lines.length)));
  const height = 40 + heights[0] + 12 + heights[1];
  pdf.box(M, y, RIGHT - M, height);
  facts.forEach((column, c) => column.forEach((fact, row) => {
    const x = M + 20 + c * 229, top = y + 20 + (row ? heights[0] + 12 : 0);
    pdf.text(fact.label, x, top + 12, 12);
    fact.lines.forEach((line, i) => pdf.text(line, x, top + 32 + i * 18, 14, { bold: true }));
  }));
  y += height + 36;

  const heading = () => {
    pdf.text('Producto', M, y, 12, { bold: true });
    pdf.text('Cantidad', QUANTITY, y, 12, { bold: true, right: true });
    pdf.text('Precio', PRICE, y, 12, { bold: true, right: true });
    pdf.text('Subtotal', RIGHT, y, 12, { bold: true, right: true });
    y += 12;
    pdf.line(M, y, RIGHT - M);
  };
  const room = (needed: number) => { if (y + needed > PDF_HEIGHT - 120) { pdf.addPage(); y = M + 12; return true; } return false; };
  if (sale.items.length) heading();
  for (const item of sale.items) {
    const lines = wrapText(item.name, 14, QUANTITY - M - 90);
    if (room(24 + lines.length * 20)) heading();
    lines.forEach((line, i) => pdf.text(line, M, y + 27 + i * 20, 14));
    pdf.text(String(item.quantity), QUANTITY, y + 27, 14, { right: true });
    pdf.text(formatMoney(item.unitPrice), PRICE, y + 27, 14, { right: true });
    pdf.text(formatMoney(item.total), RIGHT, y + 27, 14, { right: true });
    y += 24 + lines.length * 20;
    pdf.line(M, y, RIGHT - M);
  }

  room(refund || receipt.cancelled ? 260 : 170);
  y += 38;
  const left = RIGHT - 280;
  wrapText(sale.totalInWords, 13, 380).forEach((line, i) => pdf.text(line, M, y + i * 20, 13));
  const rows: [string, number][] = [];
  if (sale.items.length) rows.push(['Productos', sale.subtotal]);
  if (sale.discount > 0) rows.push(['Descuento', -sale.discount]);
  if (sale.deliveryFee > 0) rows.push(['Envío', sale.deliveryFee]);
  for (const [label, value] of rows) { pdf.text(label, left, y, 14); pdf.text(value < 0 ? `-${formatMoney(-value)}` : formatMoney(value), RIGHT, y, 14, { right: true }); y += 28; }
  pdf.line(left, y - 10, 280);
  y += 20;
  pdf.text('Total', left, y, 22, { bold: true });
  pdf.text(formatMoney(sale.total), RIGHT, y, 22, { bold: true, right: true });
  if (sale.received !== null && sale.payment === 'CASH')
    for (const [label, value] of [['Recibido', sale.received], ['Cambio', sale.change ?? 0]] as const) { y += 26; pdf.text(label, left, y, 14); pdf.text(formatMoney(value), RIGHT, y, 14, { right: true }); }
  if (refund || receipt.cancelled) {
    const detail = wrapText(refund ? [refund.date, refundItems(refund)].filter(Boolean).join(', ') : 'Falta devolver el pago.', 13, 256);
    y += 24;
    pdf.box(left, y, 280, 38 + detail.length * 20 + (refund ? 24 : 0));
    pdf.text(refund ? 'Devuelto' : 'Pedido cancelado', left + 12, y + 24, 14, { bold: true });
    if (refund) pdf.text(formatMoney(refund.amount), RIGHT - 12, y + 24, 14, { bold: true, right: true });
    y += 46;
    for (const line of detail) { pdf.text(line, left + 12, y, 13); y += 20; }
    if (refund) { pdf.text('Total después de la devolución', left + 12, y, 12, { bold: true }); pdf.text(formatMoney(refund.remaining), RIGHT - 12, y, 12, { bold: true, right: true }); }
  }

  const footer = store.footer ? wrapText(store.footer, 13, RIGHT - M) : [];
  y = PDF_HEIGHT - M - footer.length * 20 - 14;
  pdf.line(M, y - 26, RIGHT - M);
  pdf.text('Este documento no es una factura.', M, y, 13, { bold: true });
  footer.forEach((line, i) => pdf.text(line, M, y + 22 + i * 20, 13));
  return pdf.toBytes();
}

const fileName = (receipt: SaleReceipt) => `comprobante-${receipt.number}.pdf`;

export async function saleReceiptFile(receipt: SaleReceipt) {
  return new File([await saleReceiptPdf(receipt)], fileName(receipt), { type: 'application/pdf' });
}

export async function downloadSaleReceipt(receipt: SaleReceipt) {
  const url = URL.createObjectURL(await saleReceiptFile(receipt));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName(receipt);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
