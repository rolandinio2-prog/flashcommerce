import type {DriverActiveDelivery} from './flash-api';

/** «Mr. Pollo, Sucursal Equipetrol»; the business is not repeated when the branch name already has it. */
export function placeName(business?: string | null, branch?: string | null): string {
  const b = business?.trim() ?? '', s = branch?.trim() ?? '';
  if (!b || !s) return b || s;
  return s.toLowerCase().includes(b.toLowerCase()) ? s : `${b}, ${s}`;
}

/** Where the driver picks up. A courier request is picked up at the store's client, not at the store. */
export function pickupName(item: DriverActiveDelivery, business?: string | null): string {
  return item.pickup ? item.branchOrigin?.name ?? '' : placeName(business, item.branchOrigin?.name);
}

/** «hace un momento», «hace 2 min», «hace 3 h», «hace 2 días». A phone clock that runs late reads as «un momento». */
export function ago(iso: string | null | undefined, now: number): string | null {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return null;
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
}

/** Time of the last step: «Asignado hace 2 min», «Recogido hace 1 min», «Llegaste hace 1 min». Null with an older API. */
export function stepTime(item: DriverActiveDelivery, now: number): string | null {
  const {assignedAt, pickedUpAt, arrivedAt} = item.assignment;
  const [verb, at] =
    item.delivery.status === 'ARRIVED' ? ['Llegaste', arrivedAt]
    : ['PICKED_UP', 'EN_ROUTE'].includes(item.delivery.status) ? ['Recogido', pickedUpAt]
    : ['Asignado', assignedAt];
  const text = ago(at, now);
  return text && `${verb} ${text}`;
}
