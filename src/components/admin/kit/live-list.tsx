"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Wifi, WifiOff } from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { realtimeTopic } from "@/lib/realtime-topic";
import { subscribeLive, type LiveState } from "@/lib/realtime/live";
import { cn } from "@/lib/utils";

export type LiveTable = { table: string; event?: "INSERT" | "UPDATE" | "DELETE" | "*"; filter?: string };

/* Every live subscriber on a page (the list's pill, the shell's badge counter) funnels through one timer, so a
   burst of events, or two subscribers seeing the same event, costs one `router.refresh()` round trip. */
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let pendingFn: (() => void) | null = null;
export function requestLiveRefresh(fn: () => void, delayMs = 500) {
  pendingFn = fn;
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => { pendingTimer = null; const f = pendingFn; pendingFn = null; f?.(); }, delayMs);
}

/* The admin frame's own refetch (set by LiveCounts while it is mounted), so a part of the admin that learns
   of a change some other way can ask for the same, shared, refetch instead of starting its own. */
let frameRefresh: (() => void) | null = null;
/**
 * "Something changed: bring the admin page up to date soon." Used by the order-alert feed, whose own slow
 * poll notices a new order even when Realtime delivered nothing. Coalesced with every other live refresh;
 * does nothing outside the admin frame.
 */
export function nudgeLiveRefresh(delayMs = 1500) { if (frameRefresh) requestLiveRefresh(frameRefresh, delayMs); }

/** A tab hidden for longer than this may have slept through changes (its timers and socket are throttled). */
const AWAY_MS = 20_000;

/** `router.refresh()` that waits while the tab is hidden and runs once when it is shown again. */
function useQuietRefresh(run: () => void) {
  const dirtyRef = React.useRef(false);
  const refresh = React.useCallback(() => {
    if (document.visibilityState === "hidden") { dirtyRef.current = true; return; }
    dirtyRef.current = false;
    run();
  }, [run]);
  return { refresh, dirtyRef };
}

type Bind = (channel: RealtimeChannel, bump: () => void) => RealtimeChannel;

/**
 * One Realtime channel that keeps a server-rendered admin screen current through `router.refresh()`.
 *
 * Always (each has a cause):
 *  - an event on the channel → a debounced refetch (shared timer, see `requestLiveRefresh`);
 *  - changes start flowing again after they were not (reconnect, refused subscription) → one refetch for
 *    whatever was missed (`subscribeLive`);
 *  - the tab is shown again with a refetch owed, the network returns, the page is restored from the
 *    back/forward cache → one refetch.
 * Only for a screen that is a list (`list`), where a refetch can never cost the admin anything:
 *  - while changes are NOT flowing → a refetch every `pollMs`;
 *  - while they are → a slow one every `reconcileMs`, as a safety net;
 *  - the tab comes back after `AWAY_MS`, or while changes are not flowing, or the first confirmation was slow → one refetch.
 * A hidden tab does none of it; it catches up when shown.
 */
function useLiveFeed({ topic, bind, bindKey, refresh, dirtyRef, debounceMs, list }: {
  topic: string; bind: Bind; /** Changes when the bindings do. */ bindKey: string; refresh: () => void; dirtyRef: React.RefObject<boolean>; debounceMs: number;
  list?: { pollMs: number; reconcileMs: number };
}): LiveState {
  const [state, setState] = React.useState<LiveState>("connecting");
  const bindRef = React.useRef(bind);
  React.useEffect(() => { bindRef.current = bind; });
  const pollMs = list?.pollMs ?? 0; const reconcileMs = list?.reconcileMs ?? 0; const isList = Boolean(list);

  React.useEffect(() => {
    const supabase = createClient();
    const bump = () => requestLiveRefresh(refresh, debounceMs);
    let current: LiveState = "connecting";
    const ch = bindRef.current(supabase.channel(realtimeTopic(topic)), bump);
    const stop = subscribeLive(ch, { onState: (s) => { current = s; setState(s); }, onCatchUp: (why) => { if (why === "recovered" || isList) bump(); } });

    const poll = pollMs ? setInterval(() => { if (current !== "live") bump(); }, pollMs) : null;
    const reconcile = reconcileMs ? setInterval(() => { if (current === "live") bump(); }, reconcileMs) : null;
    let hiddenAt = document.visibilityState === "hidden" ? Date.now() : 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      const away = hiddenAt ? Date.now() - hiddenAt : 0; hiddenAt = 0;
      if (dirtyRef.current || (isList && (current !== "live" || away > AWAY_MS))) bump();
    };
    const onOnline = () => bump();
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) bump(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      stop(); void supabase.removeChannel(ch); if (poll) clearInterval(poll); if (reconcile) clearInterval(reconcile);
      document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("online", onOnline); window.removeEventListener("pageshow", onPageShow);
    };
  }, [topic, bindKey, refresh, dirtyRef, debounceMs, pollMs, reconcileMs, isList]);
  return state;
}

/** New orders, and edits that change an order's status; other edits to an order do not move the counts. */
const bindOrderCounts: Bind = (ch, bump) => ch
  .on("postgres_changes", { event: "INSERT", schema: "public", table: "orders" }, bump)
  .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders" }, (payload) => {
    const o = payload.old as { status?: string } | null; const n = payload.new as { status?: string };
    if (!o?.status || o.status !== n.status) bump();
  });

/**
 * Keeps the nav badges (active orders, requests, payments, wholesale) and any admin page current when an order
 * is placed or changes status, on every admin page, not only the orders list. No pill: a page's LiveList is
 * the visible state. Shares the refresh timer above, so on such a page the two never refresh twice.
 *
 * There is deliberately no timed refetch here, live or not: this runs on every admin page, forms included,
 * and a page-wide refetch on a clock (or on every return to the tab) would land under a half-edited form
 * (Settings rebuilds its draft whenever its data arrives again). Every refetch it makes has a cause: an
 * order event, changes flowing again after a reconnect, the network coming back, or `nudgeLiveRefresh()`
 * from the order-alert feed, whose own 30 s read notices a new order even if Realtime delivered nothing.
 * Screens that are lists carry a LiveList, which also polls and reconciles on a timer.
 */
export function LiveCounts() {
  const router = useRouter();
  const run = React.useCallback(() => React.startTransition(() => router.refresh()), [router]);
  const { refresh, dirtyRef } = useQuietRefresh(run);
  React.useEffect(() => { frameRefresh = refresh; return () => { if (frameRefresh === refresh) frameRefresh = null; }; }, [refresh]);
  useLiveFeed({ topic: "admin-counts", bind: bindOrderCounts, bindKey: "orders", refresh, dirtyRef, debounceMs: 1200 });
  return null;
}

/**
 * Keeps a server-rendered admin list current without a page reload. One Realtime channel on the given
 * tables; every change re-renders the Server Component tree through `router.refresh()` (debounced, so a
 * burst of events costs one round trip), which keeps the URL filters, pagination and any open quick view
 * exactly as they are and cannot duplicate rows because the server is the only source of rows.
 *
 * "Live" is said only once the server has confirmed the Postgres subscription behind the channel (a joined
 * channel alone delivers nothing yet). Until then, and whenever Realtime is not delivering, the list polls
 * instead. The first moment after a reconnect, a return to the tab or the network coming back always
 * refetches, so nothing missed while away is lost, and a slow reconcile runs even while live. The pill tells
 * the admin which of these is happening.
 */
export function LiveList({ topic, tables, pollMs = 30_000, reconcileMs = 120_000, className }: {
  topic: string; tables: LiveTable[]; /** Poll interval while Realtime is unavailable. */ pollMs?: number; /** Safety refetch while live. */ reconcileMs?: number; className?: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const tablesKey = JSON.stringify(tables);
  const run = React.useCallback(() => start(() => router.refresh()), [router]);
  const { refresh, dirtyRef } = useQuietRefresh(run);
  const bind = React.useCallback<Bind>((ch, bump) => {
    for (const t of JSON.parse(tablesKey) as LiveTable[]) {
      ch.on("postgres_changes", { event: (t.event ?? "*") as "*", schema: "public", table: t.table, ...(t.filter ? { filter: t.filter } : {}) }, bump);
    }
    return ch;
  }, [tablesKey]);
  const list = React.useMemo(() => ({ pollMs, reconcileMs }), [pollMs, reconcileMs]);
  const state = useLiveFeed({ topic, bind, bindKey: tablesKey, refresh, dirtyRef, debounceMs: 500, list });

  const label = state === "live" ? "Live" : state === "connecting" ? "Connecting…" : `Live updates unavailable · refreshing every ${Math.round(pollMs / 1000)} s`;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-semibold", className)} role="status" aria-live="polite">
      <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-1", state === "live" ? "bg-success-50 text-success" : state === "connecting" ? "bg-surface-2 text-ink-3" : "bg-warning-50 text-warning")} title={state === "live" ? "New orders and status changes appear here as they happen" : state === "connecting" ? "Connecting to live updates" : "Realtime is not connected; the list is refreshed on a timer instead"}>
        {state === "live" ? <Wifi className="h-3 w-3" aria-hidden /> : <WifiOff className="h-3 w-3" aria-hidden />}{label}
      </span>
      <button type="button" onClick={refresh} disabled={pending} aria-label="Refresh list" title="Refresh now"
        className="tap inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-60">
        <RefreshCw className={cn("h-3.5 w-3.5", pending && "animate-spin")} aria-hidden />
      </button>
    </span>
  );
}
