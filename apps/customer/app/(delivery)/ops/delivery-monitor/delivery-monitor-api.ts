import {apiRequest, FlashApiError} from '../../../../lib/flash-api';
import {withReadDeadline} from '../../../../lib/read-deadline';
import {parseMonitorRoute, parseMonitorSnapshot} from './delivery-monitor-contract';
import type { DeliveryMonitorSnapshot } from './delivery-monitor.types';

export class MonitorAccessError extends Error {
  constructor(public status: number) { super(status === 401 ? 'Tu sesión venció. Inicia sesión en Operaciones.' : 'No tienes acceso al monitor de esta sucursal.'); }
}

const BASE = '/api/v1/ops/delivery-monitor';

/** One monitor request with its deadline. Losing the access is its own error: the screen closes instead of retrying. */
const monitorRequest = <T>(path: string, method: 'GET' | 'POST', signal: AbortSignal | undefined, read: (payload: unknown) => T) =>
  withReadDeadline(async (deadline) => {
    const payload = await apiRequest<unknown>(BASE + path, { method, cache: 'no-store', signal: deadline }).catch((error: unknown) => {
      throw error instanceof FlashApiError && (error.status === 401 || error.status === 403) ? new MonitorAccessError(error.status) : error;
    });
    return read(payload);
  }, { signal });

export interface GetDeliveryMonitorSnapshotInput {
  tenantCode: string;
  branchCode: string;
}

export interface DeliveryMonitorRealtimeSession {
  version: 'delivery-monitor.realtime-session.v1';
  topic: string;
  accessToken: string;
  expiresAt: string;
}

function requireInput(
  input: GetDeliveryMonitorSnapshotInput,
): {
  tenantCode: string;
  branchCode: string;
} {
  const tenantCode =
    input.tenantCode.trim();

  const branchCode =
    input.branchCode.trim();

  if (!tenantCode) {
    throw new Error(
      'Falta el código del negocio.',
    );
  }

  if (!branchCode) {
    throw new Error(
      'Falta el código de la sucursal.',
    );
  }

  return {
    tenantCode,
    branchCode,
  };
}

export async function getDeliveryMonitorSnapshot(
  input: GetDeliveryMonitorSnapshotInput,
  options?: { stateOnly?: boolean; signal?: AbortSignal },
): Promise<DeliveryMonitorSnapshot> {
  const normalized =
    requireInput(input);

  const query =
    new URLSearchParams({
      tenant:
        normalized.tenantCode,

      branch:
        normalized.branchCode,
    });

  return monitorRequest(`/${options?.stateOnly ? 'state' : 'active'}?${query}`, 'GET', options?.signal,
    (payload) => parseMonitorSnapshot(payload as DeliveryMonitorSnapshot));
}

export async function getDeliveryMonitorRoute(
  input: GetDeliveryMonitorSnapshotInput & {
    deliveryId: string;
    signal?: AbortSignal;
  },
): Promise<DeliveryMonitorSnapshot['items'][number]['route']> {
  const normalized =
    requireInput(input);

  const deliveryId =
    input.deliveryId.trim();

  if (!deliveryId) {
    throw new Error(
      'Falta la entrega.',
    );
  }

  const query = new URLSearchParams({
    tenant: normalized.tenantCode,
    branch: normalized.branchCode,
  });

  return monitorRequest(`/deliveries/${encodeURIComponent(deliveryId)}/route?${query}`, 'GET', input.signal, parseMonitorRoute);
}
export async function getDeliveryMonitorRealtimeSession(
  input: GetDeliveryMonitorSnapshotInput,
  signal?: AbortSignal,
): Promise<DeliveryMonitorRealtimeSession> {
  const normalized =
    requireInput(input);

  const query =
    new URLSearchParams({
      tenant:
        normalized.tenantCode,

      branch:
        normalized.branchCode,
    });

  return monitorRequest(`/realtime-session?${query}`, 'POST', signal, (value) => {
    const payload = value as DeliveryMonitorRealtimeSession | undefined;
    if (
      payload?.version !== 'delivery-monitor.realtime-session.v1' ||
      typeof payload.topic !== 'string' || !payload.topic.startsWith('delivery-monitor:') ||
      typeof payload.accessToken !== 'string' || !payload.accessToken ||
      typeof payload.expiresAt !== 'string' || !Number.isFinite(Date.parse(payload.expiresAt))
    ) throw new Error('No pudimos abrir el seguimiento en vivo. Lo intentamos de nuevo en unos segundos.');
    return payload;
  });
}