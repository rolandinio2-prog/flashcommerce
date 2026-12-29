'use client';

import { useEffect, useRef, useState } from 'react';

import {
  OFFER_OF,
  getBranchServices,
  saveBranchPayments,
  saveBranchServices,
  type BranchServiceKey,
  type BranchServices,
  type BranchServiceState,
} from '../../../../lib/flash-api';
import s from './admin.module.css';

const STATES: [BranchServiceState, string][] = [['ENABLED', 'Activo'], ['DRAINING', 'Pausado'], ['DISABLED', 'Apagado']];

/** What each service means for the buyer, under its name. */
const HELP: Record<BranchServiceKey, string> = {
  ORDERING: 'Si lo pausas, no entra ningún pedido nuevo en línea.',
  DELIVERY: 'Envíos dentro de tu ciudad.',
  TAKEAWAY: 'El cliente paga en línea y recoge.',
  PICKUP: 'El cliente elige el día y la hora para recoger.',
  DINE_IN: 'Pedidos desde la mesa con su código QR.',
  RESERVATIONS: 'Los clientes reservan mesa con día y hora.',
};

/** T8 «Sucursal» (gkqL6): service states, cash on delivery and the reason for the change. */
/** P5: only the services the business offers (every service on an older API without `offered`). */
const shown = (services: BranchServices, key: BranchServiceKey) =>
  OFFER_OF[key] === null || !services.offered || services.offered.includes(OFFER_OF[key]);

export default function AdminBranchOperationsPanel({ hasDrivers }: { hasDrivers: boolean }) {
  const [services, setServices] = useState<BranchServices | null>(null);
  const [draft, setDraft] = useState<BranchServices['states'] | null>(null);
  const [cod, setCod] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [reload, setReload] = useState(0);
  const flight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    getBranchServices(controller.signal)
      .then((v) => { setServices(v); setDraft({ ...v.states }); setCod(!!v.cashOnDelivery); setUncertain(false); setError(''); })
      .catch(() => { if (!controller.signal.aborted) setError('No pudimos cargar los servicios. Verifica tu sesión de administrador y recarga la página.'); });
    return () => controller.abort();
  }, [reload]);

  const statesChanged = !!services && !!draft && JSON.stringify(services.states) !== JSON.stringify(draft);
  const codChanged = !!services && cod !== !!services.cashOnDelivery;
  const dirty = statesChanged || codChanged;

  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);

  async function save() {
    if (flight.current || !services || !draft || !dirty || uncertain || reason.trim().length < 5) return;
    flight.current = true; setBusy(true); setError(''); setNotice('');
    try {
      if (statesChanged) await saveBranchServices({ revision: services.revision, states: draft, reason });
      if (codChanged) await saveBranchPayments({ cashOnDelivery: cod, reason });
      setNotice('Servicios guardados. Los pedidos anteriores conservan sus datos.');
      setReason('');
      setReload((v) => v + 1);
    } catch {
      setError('No pudimos confirmar el guardado. Recarga los datos y revisa si el cambio quedó antes de volver a guardar.');
      setUncertain(true);
    } finally { flight.current = false; setBusy(false); }
  }

  return (
    <section className={s.card} aria-labelledby="services-title">
      <div className={s.cardHead}>
        <h2 id="services-title" className={s.cardTitle}>Servicios</h2>
        <p className={s.help}>Pausado deja de recibir pedidos nuevos y termina los que ya están en curso.</p>
      </div>
      {!services || !draft ? (
        error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando servicios…</p>
      ) : (
        <form style={{ display: 'flex', flexDirection: 'column', gap: 16 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {(Object.keys(draft) as BranchServiceKey[]).filter((key) => shown(services, key)).map((key) => (
            <div key={key} className={s.service} role="group" aria-labelledby={`service-${key}`}>
              <div>
                <p id={`service-${key}`} className={s.itemName}>{services.labels[key]}</p>
                <p className={s.help}>{HELP[key]}{services.active[key] > 0 && ` ${services.active[key] === 1 ? '1 pendiente' : `${services.active[key]} pendientes`}${key === 'DINE_IN' ? ' entre pedidos, reservas y mesas' : ''}.`}</p>
              </div>
              <div className={s.segmented}>
                {STATES.map(([state, label]) => {
                  const on = draft[key] === state;
                  const locked = state === 'DISABLED' && (services.states[key] === 'ENABLED' || services.active[key] > 0);
                  return (
                    <button key={state} type="button" aria-pressed={on} disabled={busy || uncertain || (locked && !on)}
                      title={locked && !on ? 'Primero pausa el servicio y espera a que no queden pendientes.' : undefined}
                      className={`${s.seg} ${on ? (state === 'ENABLED' ? s.segOn : s.segRest) : ''}`}
                      onClick={() => { setDraft({ ...draft, [key]: state }); setNotice(''); }}>
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {services.offered && !services.offered.includes('DINE_IN') && (
            <p className={`${s.notice}`}>«Comer en el local» y «Reservas» son solo para el rubro Comida. Si tu negocio cambia de rubro, FastPay los activa.</p>
          )}
          {!services.deliveryConfigured && shown(services, 'DELIVERY') && <p className={`${s.notice} ${s.bad}`}>Delivery necesita su ubicación y tarifas antes de recibir pedidos.</p>}
          {/* V6: only a FastPay driver collects cash; the store's own delivery leaves already paid with QR. */}
          {hasDrivers && <label className={s.row} style={{ alignItems: 'flex-start' }}>
            <span className={s.grow}>
              <span className={s.itemName} style={{ display: 'block' }}>Efectivo al recibir</span>
              <span className={s.help} style={{ display: 'block' }}>En delivery, el cliente puede pagar en efectivo. El repartidor cobra y rinde en Caja.</span>
            </span>
            <input type="checkbox" role="switch" className="sr-only" checked={cod} disabled={busy || uncertain || !services.deliveryConfigured} onChange={(e) => { setCod(e.target.checked); setNotice(''); }} />
            <span className={`${s.switch} ${cod ? s.switchOn : ''}`} aria-hidden="true" style={{ marginTop: 9 }} />
          </label>}
          <label className={s.label}>Motivo del cambio
            <input className={s.input} minLength={5} maxLength={200} disabled={busy || uncertain} placeholder="Ej.: cerramos por inventario" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
          {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
          <div className={s.end}>
            {uncertain && <button type="button" className={s.btn} onClick={() => setReload((v) => v + 1)}>Recargar datos</button>}
            <button type="submit" className={s.btnPrimary} disabled={busy || uncertain || !dirty || reason.trim().length < 5}>{busy ? 'Guardando…' : 'Guardar servicios'}</button>
          </div>
        </form>
      )}
    </section>
  );
}
