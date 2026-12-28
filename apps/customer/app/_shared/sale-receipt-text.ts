import type { SaleReceipt } from '../../lib/flash-api';

export const PAYMENT: Record<string, string> = { QR: 'QR', CASH: 'Efectivo', DRIVER_CASH: 'Efectivo al repartidor' };
export const FULFILLMENT: Record<string, string> = { LOCAL: 'En el local', DELIVERY: 'Delivery', SHIPPING: 'Encomienda', PICKUP: 'Retiro en tienda' };
/** What the buyer reads: the same names as in the checkout and the tracking (T5). The ones above are the store's. */
const BUYER_FULFILLMENT: Record<string, string> = { LOCAL: 'En el local', DELIVERY: 'Envío a domicilio', SHIPPING: 'Envío a otra ciudad', PICKUP: 'Retiro en la tienda' };
export const ORIGIN: Record<string, string> = { CAJA: 'Caja', ONLINE: 'Tienda en línea', LIVE: 'En vivo', TABLE: 'Mesa', COURIER: 'Solicitud de envío' };

export const initials = (name: string) => name.split(/\s+/).filter(word => /^\p{L}/u.test(word)).slice(0, 2).map(word => word[0]).join('').toUpperCase() || 'FP';
export const branchLabel = (name: string) => /^(sucursal|casa matriz)/i.test(name) ? name : `Sucursal ${name}`;
export const placeLabel = ({ tableCode, fulfillment }: SaleReceipt['sale']) => tableCode && fulfillment === 'LOCAL' ? `En el local, mesa ${tableCode}` : BUYER_FULFILLMENT[fulfillment] ?? fulfillment;
export const refundItems = (refund: NonNullable<SaleReceipt['refund']>) => refund.items.map(item => `${item.quantity} ${item.name}`).join(', ');
