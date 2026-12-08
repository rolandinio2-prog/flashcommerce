"use client";

import { useEffect, useState } from "react";

import { type PublicLive, livePublic, watching } from "../../../lib/live-api";
import { Icon } from "./fp-icons";
import s from "./live-banner.module.css";

const hour = (iso: string) => new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false });
const shortDay = (iso: string) => `${new Date(iso).toLocaleDateString("es-BO", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "")}, ${hour(iso)}`;

/** Live Social + L2: the live now (thumbnail, start time, viewers) or the next scheduled live. Hidden without Live. */
export default function LiveBanner({ tenant, branch }: { tenant: string; branch: string }) {
  const [data, setData] = useState<PublicLive | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => livePublic.current(tenant, branch).then((d) => alive && setData(d), () => undefined);
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [tenant, branch]);
  if (!data) return null;
  const href = `/live/${encodeURIComponent(tenant)}/${encodeURIComponent(branch)}`;
  const v = data.session;
  if (v?.status === "LIVE")
    return (
      <a href={href} className={`${s.banner} ${s.live}`} aria-label={`En vivo ahora: ${v.title}${watching(v.viewers) ? `, ${watching(v.viewers)}` : ""}. Entrar al vivo`}>
        <span className={s.thumb} style={v.thumbnailUrl ? { backgroundImage: `url(${v.thumbnailUrl})` } : undefined}><span className={s.tag}>En vivo</span></span>
        <span className={s.text}>
          <span className={s.over}>{v.startedAt ? `Empezó a las ${hour(v.startedAt)}` : "En vivo ahora"}</span>
          <span className={s.title}>{v.title}</span>
          {watching(v.viewers) && <span className={s.viewers}><Icon name="eye" size={14} />{watching(v.viewers)}</span>}
        </span>
        <span className={s.go} aria-hidden="true"><Icon name="chevron" /></span>
      </a>
    );
  const next = v?.status === "SCHEDULED" && v.scheduledFor ? { title: v.title, scheduledFor: v.scheduledFor } : data.upcoming?.[0];
  if (!next) return null;
  return (
    <a href={href} className={`${s.banner} ${s.next}`} aria-label={`Próximo vivo, ${shortDay(next.scheduledFor)}: ${next.title}`}>
      <span className={s.thumb} aria-hidden="true"><Icon name="calendar" size={24} /></span>
      <span className={s.text}>
        <span className={s.over}>Próximo vivo: {shortDay(next.scheduledFor)}</span>
        <span className={s.title}>{next.title}</span>
      </span>
      <span className={s.go} aria-hidden="true"><Icon name="chevron" /></span>
    </a>
  );
}
