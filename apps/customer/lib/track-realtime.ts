"use client";

import { RealtimeClient, type RealtimeChannel } from "@supabase/realtime-js";
import { useEffect, useRef, useState } from "react";

import { apiRequest } from "./flash-api";

/*
 * Customer tracking in real time. The database sends a signal without data on the private topic
 * «track:<order id>» (migration order_tracking_realtime_v1) when the order, its delivery, the driver's
 * location, a refund or a shipment changes; the page then reads the change from the API. To listen,
 * the page gets a short-lived pass from the API with its tracking token; only the database sends.
 */

export type TrackChange = "order" | "delivery" | "location";

type Pass = { topic: string; accessToken: string; expiresAt: string };

function config() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)?.trim();
  return url && key ? { url: `${url.replace(/\/+$/, "")}/realtime/v1`, key } : null;
}

const getPass = (trackingToken: string) =>
  apiRequest<Pass>(`/api/v1/orders/track/${encodeURIComponent(trackingToken)}/realtime`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    cache: "no-store",
  });

/**
 * Calls `onChange(what)` when the order changes, and once with every kind after a reconnection
 * (signals may have been missed). Returns whether the connection is up, so the page can slow its
 * fallback refresh. `enabled` false closes the connection (finished orders).
 */
export function useTrackChanges(trackingToken: string, enabled: boolean, onChange: (what: TrackChange) => void) {
  const [connected, setConnected] = useState(false);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const cfg = config();
    if (!enabled || !cfg) return;
    let closed = false;
    let everConnected = false;
    let renew: ReturnType<typeof setTimeout> | undefined;
    let client: RealtimeClient | undefined;
    let channel: RealtimeChannel | undefined;

    const status = (up: boolean) => {
      if (closed) return;
      setConnected(up);
      if (up && everConnected) (["order", "delivery", "location"] as const).forEach((w) => latest.current(w));
      if (up) everConnected = true;
    };

    const connect = async () => {
      if (closed) return;
      let pass: Pass;
      try {
        pass = await getPass(trackingToken);
      } catch {
        // Without a pass the page keeps its fallback refresh; try again in a while.
        if (!closed) renew = setTimeout(() => void connect(), 30_000);
        return;
      }
      if (closed) return;
      if (!client) {
        client = new RealtimeClient(cfg.url, { params: { apikey: cfg.key } });
        await client.setAuth(pass.accessToken);
        if (closed) return;
        channel = client
          .channel(pass.topic, { config: { private: true } })
          .on("broadcast", { event: "CHANGED" }, (msg: { payload?: { what?: unknown } }) => {
            const what = msg.payload?.what;
            if (what === "order" || what === "delivery" || what === "location") latest.current(what);
          })
          .subscribe((s) => status(s === "SUBSCRIBED"));
      } else {
        await client.setAuth(pass.accessToken);
      }
      const renewIn = Math.max(60_000, Date.parse(pass.expiresAt) - Date.now() - 10 * 60_000);
      if (!closed) renew = setTimeout(() => void connect(), renewIn);
    };
    void connect();

    return () => {
      closed = true;
      setConnected(false);
      if (renew) clearTimeout(renew);
      const c = client;
      if (c && channel) void c.removeChannel(channel).finally(() => c.disconnect());
      else c?.disconnect();
    };
  }, [trackingToken, enabled]);

  return connected;
}
