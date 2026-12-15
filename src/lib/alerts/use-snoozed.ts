"use client";
import * as React from "react";

const KEY = "md-order-alert-snoozed";
const CHANNEL = "md-order-alerts";
type Message = { type: "snooze"; id: string; on: boolean } | { type: "reload" };

function read(): Set<string> { try { return new Set(JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as string[]); } catch { return new Set(); } }
/** Always applied to what is stored now: the order and the request popup share the list. */
function store(id: string, on: boolean): Set<string> {
  const s = read(); if (on) s.add(id); else s.delete(id);
  try { sessionStorage.setItem(KEY, JSON.stringify([...s])); } catch { /* private mode */ }
  return s;
}
function post(m: Message) { try { const bc = new BroadcastChannel(CHANNEL); bc.postMessage(m); bc.close(); } catch { /* unsupported */ } }

/** Tell the other popups and tabs of this browser to read their feed again (something was just dealt with). */
export const announceAlertsChanged = () => post({ type: "reload" });

/**
 * The alerts (orders and service requests, by id) muted one by one in this browser session. A mute made in
 * one tab reaches the others, because the tab that rings may not be the one that was tapped. `onReload` runs
 * when another popup or tab says its feed changed.
 */
export function useSnoozed(onReload: () => void) {
  const [snoozed, setSnoozed] = React.useState<Set<string>>(() => new Set());
  React.useEffect(() => {
    const t = setTimeout(() => setSnoozed(read()), 0);
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;
    if (bc) bc.onmessage = (e: MessageEvent<Message>) => { if (e.data?.type === "snooze") setSnoozed(store(e.data.id, e.data.on)); if (e.data?.type === "reload") onReload(); };
    return () => { clearTimeout(t); bc?.close(); };
  }, [onReload]);
  const toggle = React.useCallback((id: string) => { const on = !read().has(id); setSnoozed(store(id, on)); post({ type: "snooze", id, on }); }, []);
  return { snoozed, toggle };
}
