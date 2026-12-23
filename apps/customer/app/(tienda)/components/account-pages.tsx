"use client";

import { useCallback, useEffect, useState } from "react";

import { accountApi, refreshAccountStatus, safeNext, showPhone, type OauthProvider, type StorePromotion } from "../../../lib/account-api";
import { useStorePromotions } from "../../../lib/store-promotions";
import { FlashApiError } from "../../../lib/flash-api";
import { Icon, type IconName } from "./fp-icons";
import SignIn, { shownEmail } from "./sign-in";
import { PROVIDER_NAME, ProviderLogo } from "./sign-in-parts";
import s from "./account.module.css";

export function SignInPage({ next, fromProvider, failed }: { next?: string; fromProvider?: boolean; failed?: OauthProvider }) {
  const go = () => window.location.replace(safeNext(next));
  return <main className={`${s.screen} ${s.page}`}><SignIn onDone={go} onLeave={go} next={safeNext(next)} fromProvider={fromProvider} failed={failed} /></main>;
}

const loadAccount = async () => {
  const [me, { sessions }] = await Promise.all([accountApi.me(), accountApi.sessions()]);
  return { me, sessions };
};

/** The session ended: «Ingresar», and back to this page. */
export function toSignIn() {
  void refreshAccountStatus();
  window.location.replace(`/ingresar?next=${encodeURIComponent(window.location.pathname)}`);
}

/** What an account page shows; without a session it goes to «Ingresar» and comes back. `load` must not change. */
export function useAccountData<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const reload = useCallback(async () => {
    try {
      const answer = await load();
      setData(answer);
      setError(false);
    } catch (failure) {
      if (failure instanceof FlashApiError && failure.status === 401) toSignIn();
      else setError(true);
    }
  }, [load]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the state changes after the request
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}

export function Waiting({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  if (!error) return <p role="status" className={s.help}>Cargando…</p>;
  return (
    <>
      <p role="alert" className={s.alert}><Icon name="alert" size={18} /><span>No pudimos cargar tu cuenta. Revisa tu conexión e inténtalo otra vez.</span></p>
      <button type="button" className={s.quiet} onClick={onRetry}>Reintentar</button>
    </>
  );
}

/** Without `href` it only informs. */
export function LinkRow({ href, icon, title, detail }: { href?: string; icon: IconName; title: string; detail: string }) {
  const text = <><Icon name={icon} /><span className={s.rowText}><strong>{title}</strong><small>{detail}</small></span></>;
  if (!href) return <li className={s.row}>{text}</li>;
  return (
    <li>
      <a className={s.row} href={href}>
        {text}
        <Icon name="chevron" />
      </a>
    </li>
  );
}

/** «Celular», «Celular y Google» or «Celular, Apple y Google». */
const methods = (connected: string[] = []) => ["Celular", ...connected].join(", ").replace(/, ([^,]*)$/, " y $1");

/** «Mi cuenta» (Pencil kuT75). Personal data and promotions come in later stages. */
export function AccountPage() {
  const promotions = useStorePromotions();
  const { data, error, reload } = useAccountData(loadAccount);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function leave() {
    setBusy(true);
    setFailed(false);
    try {
      await accountApi.logout();
      window.location.replace("/tiendas");
    } catch {
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <main className={`${s.screen} ${s.page}`}>
      <div className={`${s.content} ${s.account}`}>
        <a href="/tiendas" className={s.round} aria-label="Volver a las tiendas"><Icon name="back" /></a>
        {!data ? <Waiting error={error} onRetry={() => void reload()} /> : (
          <>
            <div className={s.head}><h1>{data.me.firstName} {data.me.lastName}</h1><p>+591 {showPhone(data.me.phone)}</p></div>
            <ul className={s.rows}>
              <LinkRow href="/cuenta/seguridad" icon="shield" title="Ingreso y seguridad" detail={`${methods(data.me.identities?.map((item) => PROVIDER_NAME[item.provider]))}, ${data.sessions.length === 1 ? "1 dispositivo" : `${data.sessions.length} dispositivos`}`} />
              <LinkRow href="/tiendas/pedidos" icon="orders" title="Mis pedidos" detail="Los guardados en este celular" />
              {promotions.enabled && <LinkRow href="/cuenta/promociones" icon="chat" title="Promociones" detail="Las tiendas que pueden escribirte por WhatsApp" />}
              <LinkRow href="/privacidad" icon="file" title="Términos y privacidad" detail="Qué datos guardamos y para qué" />
            </ul>
            <div>
              <button type="button" className={s.row} disabled={busy} onClick={() => void leave()}>
                <Icon name="logout" /><span className={s.rowText}><strong>{busy ? "Cerrando sesión…" : "Cerrar sesión"}</strong></span>
              </button>
              {failed && <p role="alert" className={s.error}><Icon name="alert" size={16} /><span>No pudimos cerrar la sesión. Inténtalo otra vez.</span></p>}
              <a href="/cuenta/eliminar" className={`${s.row} ${s.danger}`}>
                <Icon name="trash" /><span className={s.rowText}><strong>Eliminar mi cuenta</strong></span><Icon name="chevron" />
              </a>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

const lastSeen = (iso: string) => new Date(iso).toLocaleDateString("es-BO", { day: "numeric", month: "long" });
const isPhone = (device: string) => /android|iphone|ipad|app/i.test(device);

/** «Ingreso y seguridad» (Pencil mDSMc). Changing the phone, Google and Apple come in later stages. */
export function SecurityPage() {
  const { data, error, reload } = useAccountData(loadAccount);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function close(request: () => Promise<{ closed: number }>) {
    setBusy(true);
    setNotice(null);
    try {
      const { closed } = await request();
      setNotice(closed === 1 ? "Cerramos 1 sesión." : `Cerramos ${closed} sesiones.`);
    } catch {
      setNotice("No pudimos cerrar la sesión. Inténtalo otra vez.");
    }
    // Also after a failure: if this session ended, reading the account again leads to «Ingresar».
    await reload();
    setBusy(false);
  }

  return (
    <main className={`${s.screen} ${s.page}`}>
      <div className={`${s.content} ${s.account}`}>
        <a href="/cuenta" className={s.round} aria-label="Volver a Mi cuenta"><Icon name="back" /></a>
        <div className={s.head}><h1>Ingreso y seguridad</h1><p>Revisa cómo ingresas y dónde está abierta tu cuenta.</p></div>
        {!data ? <Waiting error={error} onRetry={() => void reload()} /> : (
          <>
            <section className={s.rows} aria-labelledby="account-methods">
              <h2 id="account-methods">Cómo ingresas</h2>
              <div className={s.row}><Icon name="phone" /><span className={s.rowText}><strong>Celular</strong><small>Terminado en {data.me.phone.slice(-4)}</small></span></div>
              {data.me.identities?.map((item) => (
                <div key={item.provider} className={s.row}>
                  <ProviderLogo provider={item.provider} />
                  <span className={s.rowText}><strong>{PROVIDER_NAME[item.provider]}</strong><small>{shownEmail(item.email) ?? "Conectada"}</small></span>
                </div>
              ))}
            </section>
            <section className={s.rows} aria-labelledby="account-sessions">
              <h2 id="account-sessions">Dónde está abierta tu cuenta</h2>
              {data.sessions.map((session) => {
                const phone = isPhone(session.device);
                return (
                  <div key={session.id} className={s.row}>
                    <Icon name={phone ? "phone" : "computer"} />
                    <span className={s.rowText}>
                      <strong>{session.device}</strong>
                      <small data-here={session.current}>{!session.current ? `Última vez: ${lastSeen(session.lastSeenAt)}` : phone ? "Este celular" : "Este equipo"}</small>
                    </span>
                    {!session.current && (
                      <button type="button" className={s.rowAction} disabled={busy} aria-label={`Cerrar la sesión de ${session.device}`}
                        onClick={() => void close(() => accountApi.closeSession(session.id))}>Cerrar</button>
                    )}
                  </div>
                );
              })}
            </section>
            <p role="status" className={s.help}>{notice}</p>
            {data.sessions.length > 1 && <button type="button" className={s.quiet} disabled={busy} onClick={() => void close(accountApi.closeOthers)}>Cerrar las demás sesiones</button>}
          </>
        )}
      </div>
    </main>
  );
}

const sinceLabel = (p: StorePromotion) =>
  `${p.source === "CHECKOUT" ? "Desde tu pedido del" : "Desde tu cuenta, el"} ${new Date(p.since).toLocaleDateString("es-BO", { day: "numeric", month: "long", timeZone: "America/La_Paz" })}`;
const storeInitials = (name: string) => name.replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

/** Mi cuenta → Promociones (Pencil fastpay-app.pen Z3uY4, ZFpKH, ofdx4). */
export function PromotionsPage() {
  const { data, error, reload } = useAccountData(accountApi.promotions);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  async function remove(id: string, name: string) {
    setBusy(id); setNotice(null); setFailed(null);
    try {
      await accountApi.removePromotion(id);
      setNotice(id === "fastpay" ? "FastPay ya no te enviará promociones." : `${name} ya no te enviará promociones. Puedes volver a darle permiso en tu próximo pedido.`);
      await reload();
    } catch {
      setFailed("No pudimos quitar el permiso. Inténtalo otra vez.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className={`${s.screen} ${s.page}`}>
      <div className={`${s.content} ${s.account}`}>
        <a href="/cuenta" className={s.round} aria-label="Volver a Mi cuenta"><Icon name="back" /></a>
        <div className={s.head}><h1>Promociones</h1><p>Las tiendas que pueden enviarte promociones por WhatsApp. Quita el permiso cuando quieras.</p></div>
        {notice && <p role="status" className={s.note} style={{ background: "var(--ok-suave)" }}><Icon name="check" size={18} /><span>{notice}</span></p>}
        {failed && <p role="alert" className={s.error}><Icon name="alert" size={16} /><span>{failed}</span></p>}
        {!data ? <Waiting error={error} onRetry={() => void reload()} /> : (
          <>
            {data.stores.length === 0 ? (
              <div className={s.note} style={{ flexDirection: "column", gap: 4 }}>
                <strong>Ninguna tienda puede enviarte promociones</strong>
                <span style={{ color: "var(--piedra)", fontSize: 13 }}>Si quieres recibirlas, marca la casilla de promociones al hacer tu próximo pedido en esa tienda.</span>
              </div>
            ) : (
              <section className={s.rows} aria-labelledby="promo-stores">
                <h2 id="promo-stores">Tiendas</h2>
                {data.stores.map((p) => (
                  <div key={p.id} className={s.row}>
                    <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 20, flexShrink: 0, display: "grid", placeItems: "center", background: p.color ?? "var(--tinta)", color: "var(--blanco)", fontSize: 15, fontWeight: 600 }}>{storeInitials(p.store)}</span>
                    <span className={s.rowText}><strong>{p.store}</strong><small>{sinceLabel(p)}</small></span>
                    <button type="button" className={s.rowAction} disabled={busy !== null} aria-label={`Quitar el permiso de ${p.store}`} onClick={() => void remove(p.id, p.store)}>{busy === p.id ? "Quitando…" : "Quitar"}</button>
                  </div>
                ))}
              </section>
            )}
            {data.fastpay && (
              <section className={s.rows} aria-labelledby="promo-fastpay">
                <h2 id="promo-fastpay">FastPay</h2>
                <div className={s.row}>
                  <Icon name="chat" />
                  <span className={s.rowText}><strong>FastPay</strong><small>Novedades de FastPay</small></span>
                  <button type="button" className={s.rowAction} disabled={busy !== null} aria-label="Quitar el permiso de FastPay" onClick={() => void remove("fastpay", "FastPay")}>{busy === "fastpay" ? "Quitando…" : "Quitar"}</button>
                </div>
                <p className={s.help}>Novedades y ofertas de la app, aparte del permiso que das a cada tienda.</p>
              </section>
            )}
            <p className={s.help}>También puedes responder BAJA a cualquier mensaje de promoción. Quitar el permiso no borra tus pedidos.</p>
          </>
        )}
      </div>
    </main>
  );
}
