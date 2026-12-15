import type { OfferedService } from "./flash-api";

/**
 * P5: what a business can offer its customers, as the platform console and Administración name it.
 * «Comer en el local» and «Reservas» exist only for the rubro Comida (same rule as the API).
 */
export const OFFERED_SERVICES: { key: OfferedService; name: string; help: string; short: string; restaurantOnly?: boolean }[] = [
  { key: "TAKEAWAY", name: "Retiro en la tienda", help: "El cliente paga en línea y recoge su pedido.", short: "Pagan en línea y recogen" },
  { key: "DELIVERY", name: "Delivery", help: "Envíos en la ciudad con su propio delivery (Yango, PedidosYa o sus motos), pagados con QR. Con el producto Delivery, también con repartidores FastPay.", short: "Con su propio delivery o con repartidores FastPay" },
  { key: "SHIPPING", name: "Envío a otras ciudades", help: "Por encomienda, con precio por ciudad.", short: "Por encomienda" },
  { key: "DINE_IN", name: "Comer en el local", help: "Pedidos desde la mesa con su código QR.", short: "Mesas con código QR. Solo Comida", restaurantOnly: true },
  { key: "RESERVATIONS", name: "Reservas", help: "Los clientes reservan mesa con día y hora.", short: "Mesa con día y hora. Solo Comida", restaurantOnly: true },
];

export const isFoodCategory = (category: string | null | undefined) => category === "COMIDA";

/** The usual services for a rubro: restaurants everything, other businesses never tables or reservations. */
export const defaultOfferedFor = (category: string | null | undefined): OfferedService[] =>
  OFFERED_SERVICES.filter((s) => isFoodCategory(category) || !s.restaurantOnly).map((s) => s.key);

/** The services that can be shown for a rubro. */
export const servicesFor = (category: string | null | undefined) =>
  OFFERED_SERVICES.filter((s) => isFoodCategory(category) || !s.restaurantOnly);
