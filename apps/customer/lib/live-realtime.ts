"use client";

import { RealtimeClient, type RealtimeChannel } from "@supabase/realtime-js";
import { useEffect, useRef, useState } from "react";

import { livePublic } from "./live-api";

/*
 * L4: a live page hears at once that something changed. The database sends a signal without data on the
 * private topic «live:<session id>» (migrations live_realtime_v1 and live_realtime_private_v1); the page then
 * reads the change from the API. To listen, the page gets a short-lived pass from the API; nobody but the
 * database can send on the topic. One connection per live, shared by every part of the page that listens.
 */

export type LiveChange = "chat" | "session" | "auction";
type Listener = { on: (what: LiveChange) => void; status: (connected: boolean) => void };

type Topic = {
  listeners: Set<Listener>;
  connected: boolean;
  everConnected: boolean;
  closed: boolean;
  client?: RealtimeClient;
  channel?: RealtimeChannel;
  renew?: ReturnType<typeof setTimeout>;
  leaving?: ReturnType<typeof setTimeout>;
};
const topics = new Map<string, Topic>();

function config() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)?.trim();
  return url && key ? { url: `${url.replace(/\/+$/, "")}/realtime/v1`, key } : null;
}

function setConnected(t: Topic, connected: boolean) {
  if (connected === t.connected) return;
  t.connected = connected;
  for (const l of t.listeners) l.status(connected);
  // After a reconnection the page may have missed signals: read everything once. The first
  // connection needs nothing, each part already read its data when it mounted.
  if (connected && t.everConnected) for (const l of t.listeners) (["chat", "session", "auction"] as const).forEach((w) => l.on(w));
  if (connected) t.everConnected = true;
}

/** Gets a pass, then joins the topic; renews the pass before it ends. Retries quietly on errors. */
async function connect(sessionId: string, t: Topic, cfg: { url: string; key: string }) {
  if (t.closed) return;
  let pass: { topic: string; accessToken: string; expiresAt: string };
  try {
    pass = await livePublic.realtime(sessionId);
  } catch {
    // Without a pass the page keeps its fallback refresh; try again in a while.
    if (!t.closed) t.renew = setTimeout(() => void connect(sessionId, t, cfg), 30_000);
    return;
  }
  if (t.closed) return;
  if (!t.client) {
    t.client = new RealtimeClient(cfg.url, { params: { apikey: cfg.key } });
    await t.client.setAuth(pass.accessToken);
    if (t.closed) return;
    t.channel = t.client
      .channel(pass.topic, { config: { private: true } })
      .on("broadcast", { event: "CHANGED" }, (msg: { payload?: { what?: unknown } }) => {
        const what = msg.payload?.what;
        if (what === "chat" || what === "session" || what === "auction") for (const l of t.listeners) l.on(what);
      })
      .subscribe((status) => setConnected(t, status === "SUBSCRIBED"));
  } else {
    await t.client.setAuth(pass.accessToken);
  }
  const renewIn = Math.max(60_000, Date.parse(pass.expiresAt) - Date.now() - 10 * 60_000);
  if (!t.closed) t.renew = setTimeout(() => void connect(sessionId, t, cfg), renewIn);
}

function close(t: Topic) {
  t.closed = true;
  if (t.renew) clearTimeout(t.renew);
  const { client, channel } = t;
  if (client && channel) void client.removeChannel(channel).finally(() => client.disconnect());
  else client?.disconnect();
}

function listen(sessionId: string, listener: Listener) {
  const cfg = config();
  if (!cfg) return () => undefined;
  const topic = `live:${sessionId}`;
  let entry = topics.get(topic);
  if (!entry) {
    const created: Topic = { listeners: new Set<Listener>(), connected: false, everConnected: false, closed: false };
    entry = created;
    topics.set(topic, created);
    void connect(sessionId, created, cfg);
  }
  if (entry.leaving) clearTimeout(entry.leaving);
  entry.leaving = undefined;
  entry.listeners.add(listener);
  listener.status(entry.connected);
  const own = entry;
  return () => {
    own.listeners.delete(listener);
    if (own.listeners.size) return;
    // Leave a moment later: a part that mounts again right away (same live) keeps the same connection.
    own.leaving = setTimeout(() => {
      if (own.listeners.size || topics.get(topic) !== own) return;
      topics.delete(topic);
      close(own);
    }, 2000);
  };
}

/**
 * Calls `refresh` when `what` changes in the live, and every `fallbackMs` while the realtime connection is
 * down (every `safetyMs` while it is up, in case a signal was lost). Returns whether it is connected.
 */
export function useLiveChanges(
  sessionId: string | null,
  what: LiveChange,
  refresh: () => void,
  { fallbackMs = 3000, safetyMs = 30_000 }: { fallbackMs?: number; safetyMs?: number } = {},
) {
  const [connected, setConnected] = useState(false);
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);
  useEffect(() => {
    if (!sessionId) return;
    // Read at once, then at most once a second: bids come in bursts, so
    // a burst of signals never makes a page read the API more than once a second.
    let pending: ReturnType<typeof setTimeout> | undefined;
    let lastRun = 0;
    const run = () => {
      if (pending) return;
      const wait = Math.max(0, lastRun + 1000 - Date.now());
      pending = setTimeout(() => {
        pending = undefined;
        lastRun = Date.now();
        latest.current();
      }, wait);
    };
    const stop = listen(sessionId, { on: (w) => w === what && run(), status: setConnected });
    return () => {
      stop();
      if (pending) clearTimeout(pending);
    };
  }, [sessionId, what]);
  useEffect(() => {
    if (!sessionId) return;
    const t = setInterval(() => latest.current(), connected ? safetyMs : fallbackMs);
    return () => clearInterval(t);
  }, [sessionId, connected, fallbackMs, safetyMs]);
  return connected;
}
