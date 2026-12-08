"use client";

import { RealtimeClient, type RealtimeChannel } from "@supabase/realtime-js";
import { useEffect, useRef, useState } from "react";

/*
 * L4: a live page hears at once that something changed. The database sends a signal without data on the
 * public topic «live:<session id>» (migration live_realtime_v1); the page then reads the change from the API.
 * One socket per tab, shared by every part of the page that listens to the same live.
 */

export type LiveChange = "chat" | "session" | "auction";
type Listener = { on: (what: LiveChange) => void; status: (connected: boolean) => void };

let client: RealtimeClient | null = null;
type Topic = { channel: RealtimeChannel; listeners: Set<Listener>; connected: boolean; everConnected: boolean; leaving?: ReturnType<typeof setTimeout> };
const topics = new Map<string, Topic>();

function realtime() {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)?.trim();
  if (!url || !key) return null;
  client = new RealtimeClient(`${url.replace(/\/+$/, "")}/realtime/v1`, { params: { apikey: key } });
  return client;
}

function listen(sessionId: string, listener: Listener) {
  const rt = realtime();
  if (!rt) return () => undefined;
  const topic = `live:${sessionId}`;
  let entry = topics.get(topic);
  if (!entry) {
    const channel = rt.channel(topic, { config: { private: false } });
    const created: Topic = { channel, listeners: new Set<Listener>(), connected: false, everConnected: false };
    entry = created;
    topics.set(topic, created);
    channel
      .on("broadcast", { event: "CHANGED" }, (msg: { payload?: { what?: unknown } }) => {
        const what = msg.payload?.what;
        if (what === "chat" || what === "session" || what === "auction") for (const l of created.listeners) l.on(what);
      })
      .subscribe((status) => {
        const connected = status === "SUBSCRIBED";
        if (connected === created.connected) return;
        created.connected = connected;
        for (const l of created.listeners) l.status(connected);
        // After a reconnection the page may have missed signals: read everything once. The first
        // connection needs nothing, each part already read its data when it mounted.
        if (connected && created.everConnected) for (const l of created.listeners) (["chat", "session", "auction"] as const).forEach((w) => l.on(w));
        if (connected) created.everConnected = true;
      });
  }
  if (entry.leaving) clearTimeout(entry.leaving);
  entry.leaving = undefined;
  entry.listeners.add(listener);
  listener.status(entry.connected);
  const own = entry;
  return () => {
    own.listeners.delete(listener);
    if (own.listeners.size) return;
    // Leave a moment later: a part that mounts again right away (same live) keeps the same channel.
    own.leaving = setTimeout(() => {
      if (own.listeners.size || topics.get(topic) !== own) return;
      topics.delete(topic);
      void rt.removeChannel(own.channel);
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
    // Read at once, then at most once a second: bids come in bursts, and the topic is public, so
    // anyone sending fake signals can make a page read the API no more than once a second.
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
