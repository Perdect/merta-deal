"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BellRing, Check, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, MapPin, VolumeX, Volume2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { realtimeTopic } from "@/lib/realtime-topic";
import { nudgeLiveRefresh } from "@/components/admin/kit/live-list";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { useNow } from "@/components/rider/use-now";
import { useRinger } from "@/lib/alerts/use-ringer";
import { shouldRing, type AlertFeed, type AlertOrder } from "@/lib/alerts/types";
import { acceptOrderAction, deliverPendingPushAction } from "@/lib/actions/alerts";
import { readOrderAlerts } from "@/lib/live-reads";
import { confirmUpiOrderPaymentAction } from "@/lib/actions/upi";
import { PAYMENT_METHOD_LABEL } from "@/lib/order-status";
import type { Notification } from "@/types/app";
import type { Tables } from "@/types/database";
import { SoundChip, type PushConfig } from "@/components/alerts/alert-setup";
import { cn, formatINR, timeAgo } from "@/lib/utils";

const SNOOZE_KEY = "md-order-alert-snoozed";
const CHANNEL = "md-order-alerts";

function readSnoozed(): Set<string> { try { return new Set(JSON.parse(sessionStorage.getItem(SNOOZE_KEY) ?? "[]") as string[]); } catch { return new Set(); } }
function writeSnoozed(s: Set<string>) { try { sessionStorage.setItem(SNOOZE_KEY, JSON.stringify([...s])); } catch { /* private mode */ } }

/**
 * Incoming-order alerts for the admin dashboard. The server feed (admin_order_alerts) is the single
 * truth: it is re-read on every Realtime change to orders, on a timer, and whenever the tab comes back,
 * so retries, reconnects and several tabs all converge on the same list and nothing rings twice for one
 * order. Ringing follows the configured policy; accepting, cancelling or the ring timeout stops it.
 * Muting only silences; it never accepts or hides the order.
 */
export function OrderAlerts({ userId, push }: { userId: string; push: PushConfig }) {
  const router = useRouter();
  const ringer = useRinger();
  const { setRinging, ping, courier } = ringer;
  const now = useNow();
  const [feed, setFeed] = React.useState<AlertFeed | null>(null);
  const [offset, setOffset] = React.useState(0);
  const [snoozed, setSnoozed] = React.useState<Set<string>>(() => new Set());
  const [collapsed, setCollapsed] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const feedRef = React.useRef<AlertFeed | null>(null);
  const seenRef = React.useRef<Set<string>>(new Set());
  const hiding = React.useRef<Set<string>>(new Set());

  // Consecutive failures while the browser is online usually mean the site was redeployed under an
  // open tab (its server-action ids no longer exist): reload once so the popup keeps working.
  const failures = React.useRef(0);
  const load = React.useCallback(async () => {
    try {
      const r = await readOrderAlerts(); // from the browser: the 30 s poll no longer wakes Vercel
      if (!r.ok) { setLoadError(r.error); return; }
      failures.current = 0;
      setLoadError(null);
      setOffset(new Date(r.data.now).getTime() - Date.now());
      const firstRead = feedRef.current === null;
      // An order tapped "Got it" / Accept a moment ago stays hidden while its request is on the way.
      const data = hiding.current.size ? { ...r.data, orders: r.data.orders.filter((o) => !hiding.current.has(o.id)) } : r.data;
      feedRef.current = data;
      setFeed(data);
      // Orders that arrived since the last read re-open the popup even if it was collapsed.
      const fresh = data.orders.filter((o) => !seenRef.current.has(o.id));
      fresh.forEach((o) => seenRef.current.add(o.id));
      if (fresh.length) setCollapsed(false);
      // This read also runs on a timer, so it notices a new order even when Realtime delivered nothing:
      // have the page behind the popup (lists, counts, badges) catch up too. Not on the first read, which
      // the server has only just drawn.
      if (fresh.length && !firstRead) nudgeLiveRefresh();
    } catch {
      failures.current += 1;
      const online = typeof navigator === "undefined" || navigator.onLine;
      if (online && failures.current >= 2) {
        const last = Number(sessionStorage.getItem("md-alerts-reload") ?? 0);
        if (Date.now() - last > 120_000) { sessionStorage.setItem("md-alerts-reload", String(Date.now())); setLoadError("Site updated · reloading…"); window.location.reload(); return; }
      }
      setLoadError(online ? "Could not reach the server. Retrying…" : "No connection. Retrying…");
    }
  }, []);

  // Snooze state is per browser session and shared with every tab (the ringing tab may be another one).
  React.useEffect(() => {
    const t = setTimeout(() => setSnoozed(readSnoozed()), 0);
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;
    if (bc) bc.onmessage = (e: MessageEvent<{ type: string; id?: string }>) => { if (e.data?.type === "snooze") setSnoozed(readSnoozed()); if (e.data?.type === "reload") void load(); };
    return () => { clearTimeout(t); bc?.close(); };
  }, [load]);

  // Initial read, slow poll (Realtime is the fast path), and a re-read when the tab or network returns.
  React.useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(load, 30_000);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", load);
    return () => { clearTimeout(first); clearInterval(id); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", load); };
  }, [load]);

  // Realtime: any order change re-reads the feed; an acceptance by someone else is announced.
  React.useEffect(() => {
    const supabase = createClient();
    let t: ReturnType<typeof setTimeout> | null = null; let flush: ReturnType<typeof setTimeout> | null = null;
    const bump = () => { if (t) clearTimeout(t); t = setTimeout(() => { void load(); }, 400); };
    const pushNow = () => {
      if (!push.configured || !courier) return;
      if (flush) clearTimeout(flush);
      flush = setTimeout(() => { void deliverPendingPushAction(); }, 1500);
    };
    const ch = supabase.channel(realtimeTopic("admin-alerts"))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "orders" }, () => { bump(); pushNow(); })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders" }, (payload) => {
        const n = payload.new as Tables<"orders">;
        const pending = feedRef.current?.orders.find((o) => o.id === n.id);
        if (pending && n.accepted_by && n.accepted_by !== userId) toast.info(`Order ${n.order_number} accepted by ${n.accepted_by_name ?? "another admin"}`);
        else if (pending && ["cancelled", "rejected"].includes(n.status)) toast.warning(`Order ${n.order_number} was ${n.status}`);
        bump();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (payload) => {
        const n = payload.new as Notification;
        if (n.type === "new_order") { bump(); pushNow(); return; }
        if (["dispatch_no_rider", "order_unattended", "rider_arrived", "exception_expired", "exception_resolved", "refund_due", "delivery_failed", "order_cancelled"].includes(n.type)) {
          ping();
          const orderId = (n.data as { order_id?: string } | null)?.order_id;
          toast.custom({ title: n.title, description: n.body, tone: "warning", action: orderId ? { label: "Open", onClick: () => router.push(`/admin/orders/${orderId}`) } : undefined });
        }
        if (n.type === "delivery_offer") pushNow();
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); if (t) clearTimeout(t); if (flush) clearTimeout(flush); };
  }, [load, userId, push.configured, courier, ping, router]);

  // Ring while any unaccepted, unsnoozed order is inside its ring or reminder window.
  // `now` is 0 until the shared clock's first tick (and on the server): nothing rings until then.
  const serverNow = now ? now + offset : 0;
  const orders = feed?.orders ?? [];
  const live = feed && serverNow ? orders.some((o) => !snoozed.has(o.id) && shouldRing(o, feed, serverNow)) : false;
  React.useEffect(() => { setRinging(live); }, [live, setRinging]);
  React.useEffect(() => () => setRinging(false), [setRinging]);

  // Tab title shows the count so a background tab is noticed.
  const count = orders.length;
  React.useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = count ? `(${count}) ${base}` : base;
    return () => { document.title = base; };
  }, [count]);

  const snooze = (id: string) => {
    const next = new Set(snoozed); if (next.has(id)) next.delete(id); else next.add(id);
    writeSnoozed(next); setSnoozed(next);
    try { new BroadcastChannel(CHANNEL).postMessage({ type: "snooze", id }); } catch { /* unsupported */ }
  };

  // Optimistic: the popup lets go of the order (and stops ringing for it) the moment it is tapped; the
  // server's answer follows. A refusal brings it back with the reason.
  const accept = async (o: AlertOrder) => {
    if (busy || hiding.current.has(o.id)) return;
    hiding.current.add(o.id);
    const requireAccept = feedRef.current?.require_accept !== false;
    const next = { ...(feedRef.current ?? { now: new Date().toISOString(), ring_seconds: 0, reminder_seconds: 0, orders: [] }), orders: (feedRef.current?.orders ?? orders).filter((x) => x.id !== o.id) };
    feedRef.current = next; setFeed(next);
    try {
      const r = await acceptOrderAction(o.id);
      if (!r.ok) { hiding.current.delete(o.id); toast.error(requireAccept ? "Could not accept" : "Could not save", r.error); await load(); return; }
      if (r.data.already) toast.info(`Order ${o.order_number} was already ${requireAccept ? "accepted" : "seen"} by ${r.data.accepted_by_name ?? "another admin"}`);
      else if (requireAccept) toast.success(`Order ${o.order_number} accepted`, "Pack it, then tap Packed to call a rider.");
      else toast.success(`Order ${o.order_number} noted`, "It is already confirmed. Pack it, then tap Packed to call a rider.");
      try { new BroadcastChannel(CHANNEL).postMessage({ type: "reload" }); } catch { /* unsupported */ }
      router.refresh();
    } catch {
      hiding.current.delete(o.id);
      toast.error(requireAccept ? "Could not accept" : "Could not save", "Check your connection and try again.");
      void load();
    } finally { setTimeout(() => hiding.current.delete(o.id), 5000); }
  };

  // Direct UPI: "received" records the bank reference and confirms the order in one step.
  const confirmUpi = async (o: AlertOrder, received: boolean, reference: string) => {
    if (busy) return;
    setBusy(o.id);
    try {
      const r = await confirmUpiOrderPaymentAction(o.id, received, reference);
      if (!r.ok) { toast.error(received ? "Could not confirm" : "Not saved", r.error); await load(); return; }
      if (received) {
        toast.success(`Order ${o.order_number} confirmed`, "Payment received. Pack it, then tap Packed to call a rider.");
        const next = { ...(feedRef.current ?? { now: new Date().toISOString(), ring_seconds: 0, reminder_seconds: 0, orders: [] }), orders: orders.filter((x) => x.id !== o.id) };
        feedRef.current = next; setFeed(next);
      } else toast.info("Marked as not received", "The customer has been told to pay or switch to cash.");
      try { new BroadcastChannel(CHANNEL).postMessage({ type: "reload" }); } catch { /* unsupported */ }
      router.refresh();
    } catch { toast.error("Could not save", "Check your connection and try again."); }
    finally { setBusy(null); }
  };

  if (!count) return null;
  const i = Math.min(index, count - 1);
  const o = orders[i]!;
  const ageSec = serverNow ? Math.max(0, Math.round((serverNow - new Date(o.created_at).getTime()) / 1000)) : 0;
  const ringingThis = !snoozed.has(o.id) && feed && serverNow ? shouldRing(o, feed, serverNow) : false;

  return <OrderAlertView collapsed={collapsed} setCollapsed={setCollapsed} count={count} live={live} o={o} i={i} ageSec={ageSec} ringingThis={ringingThis} requireAccept={feed?.require_accept}
    ringer={ringer} snoozed={snoozed} loadError={loadError} busy={busy} accept={accept} confirmUpi={confirmUpi} snooze={snooze} setIndex={setIndex} />;
}

export type OrderAlertViewProps = {
  collapsed: boolean; setCollapsed: (v: boolean) => void; count: number; live: boolean; o: AlertOrder; i: number; ageSec: number; ringingThis: boolean;
  ringer: { sound: ReturnType<typeof useRinger>["sound"]; leader: boolean; muted: boolean; unlock: () => Promise<boolean>; claim: () => void };
  /** From the feed: false = no-accept mode, the button only dismisses. */ requireAccept?: boolean;
  snoozed: Set<string>; loadError: string | null; busy: string | null; accept: (o: AlertOrder) => void | Promise<void>; confirmUpi?: (o: AlertOrder, received: boolean, reference: string) => void | Promise<void>; snooze: (id: string) => void; setIndex: React.Dispatch<React.SetStateAction<number>>;
};

/** The popup itself, free of data fetching so it can be rendered with fixture data. */
export function OrderAlertView(p: OrderAlertViewProps) {
  const { collapsed, setCollapsed, count, live, o, i, ageSec, ringingThis, ringer, snoozed, loadError, busy, accept, confirmUpi, snooze, setIndex } = p;
  const requireAccept = p.requireAccept !== false;
  const pathname = usePathname();
  if (collapsed) {
    return (
      <button type="button" onClick={() => setCollapsed(false)} aria-label={`${count} ${requireAccept ? "unaccepted" : "new"} ${count === 1 ? "order" : "orders"}, open`}
        className="fixed bottom-[calc(var(--admin-bottom-nav,0px)+1rem)] right-4 z-[65] flex h-12 items-center gap-2 rounded-full bg-brand-600 pl-3 pr-4 text-sm font-bold text-white shadow-float animate-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
        <span className="relative flex h-6 w-6 items-center justify-center"><span className={cn("absolute inset-0 rounded-full bg-white/30", live && "animate-ping")} /><BellRing className="relative h-4 w-4" aria-hidden /></span>
        {count} {requireAccept ? (count === 1 ? "order waiting" : "orders waiting") : (count === 1 ? "new order" : "new orders")}
      </button>
    );
  }

  const muted = snoozed.has(o.id);
  const onThisOrder = pathname === `/admin/orders/${o.id}`;
  const age = ageSec < 60 ? `${ageSec}s ago` : `${Math.floor(ageSec / 60)} min ago`;
  const badge = o.upi_pending ? "UPI to check" : requireAccept && o.status === "placed" ? "Accept" : null;
  return (
    <div role="alertdialog" aria-labelledby="order-alert-title" aria-describedby="order-alert-body" className="fixed inset-x-3 z-[65] mx-auto max-w-md sm:inset-x-auto sm:right-6 sm:w-[380px]" style={{ bottom: "calc(var(--admin-bottom-nav, 0px) + var(--safe-bottom) + 12px)" }}>
      <div className={cn("overflow-hidden rounded-2xl border bg-card shadow-float animate-slide-up", ringingThis ? "border-brand-500 ring-4 ring-brand-500/15" : "border-line-2")}>
        <div className="flex items-start gap-3 p-3">
          <span className="relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white">
            {ringingThis ? <span className="absolute inset-0 rounded-xl bg-brand-500 animate-ping [animation-duration:1.6s]" aria-hidden /> : null}
            <BellRing className="relative h-5 w-5" aria-hidden />
          </span>
          <div id="order-alert-body" className="min-w-0 flex-1">
            <p id="order-alert-title" className="truncate font-display text-[17px] font-extrabold tabular text-ink"><span className="sr-only">New order </span>{o.order_number}</p>
            <p className="mt-0.5 truncate text-[13px] text-ink-2">
              {badge ? <span className={cn("mr-1.5 rounded-full px-1.5 py-0.5 align-[1px] text-[10px] font-bold uppercase tracking-wide", o.upi_pending ? "bg-warning-50 text-warning" : "bg-brand-50 text-brand-700")}>{badge}</span> : null}
              <span className="font-bold text-ink">{formatINR(o.total)}</span> · {o.item_count} {o.item_count === 1 ? "item" : "items"} · {o.payment_method === "cod" ? "COD" : PAYMENT_METHOD_LABEL[o.payment_method]}{o.delivery_type === "express" ? " · Express" : o.delivery_type === "scheduled" ? " · Scheduled" : ""}
            </p>
            <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-ink-3"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{o.area || o.city || "Area not set"}</span><span aria-hidden>·</span><span className="shrink-0">{age}</span>{count > 1 ? <span className="shrink-0">· {i + 1}/{count}</span> : null}</p>
          </div>
          <div className="flex shrink-0 items-center">
            {!onThisOrder ? <Link href={`/admin/orders/${o.id}`} onClick={() => setCollapsed(true)} aria-label="Open order" title="Open order" className="tap flex h-9 w-9 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2"><ExternalLink className="h-4.5 w-4.5" /></Link> : null}
            {ringer.sound === "ready" && !ringer.leader ? <SoundChip sound={ringer.sound} leader={ringer.leader} muted={ringer.muted || muted} onClaim={ringer.claim} /> : (
              <button type="button" onClick={() => snooze(o.id)} aria-pressed={muted} aria-label={muted ? "Unmute this order" : "Mute this order"} title={muted ? "Unmute" : "Mute"}
                className={cn("tap flex h-9 w-9 items-center justify-center rounded-lg", muted ? "bg-warning-50 text-warning" : ringingThis ? "text-brand-700 hover:bg-brand-50" : "text-ink-3 hover:bg-surface-2")}>
                {muted ? <VolumeX className="h-4.5 w-4.5" /> : <Volume2 className={cn("h-4.5 w-4.5", ringingThis && "animate-pulse-soft")} />}
              </button>
            )}
            <button type="button" onClick={() => setCollapsed(true)} aria-label="Minimise" className="tap flex h-9 w-9 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2"><ChevronDown className="h-4.5 w-4.5" /></button>
          </div>
        </div>
        {ringer.sound === "locked" ? <button type="button" onClick={() => void ringer.unlock()} className="mx-3 mb-2 flex w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg bg-warning-50 px-3 py-1.5 text-left text-xs font-semibold text-warning"><Volume2 className="h-4 w-4" aria-hidden />Sound is off on this device · tap to turn on</button> : null}
        {loadError ? <p className="px-3 pb-2 text-xs text-danger">{loadError}</p> : null}
        <div className="flex gap-2 px-3 pb-3">
          {o.upi_pending ? <UpiAcceptBlock key={o.id} o={o} busy={busy === o.id} disabled={busy !== null} onConfirm={(received, ref) => void confirmUpi?.(o, received, ref)} />
            : <Button size="md" loading={busy === o.id} disabled={busy !== null} onClick={() => accept(o)} className="h-12 flex-1 rounded-xl text-[15px]"><Check className="h-4 w-4" /> {requireAccept ? "Accept order" : "Got it"}</Button>}
        </div>
        {count > 1 ? (
          <div className="flex items-center justify-between border-t border-line px-1.5 py-1">
            <button type="button" onClick={() => setIndex((x) => (x - 1 + count) % count)} aria-label="Previous order" className="tap flex h-8 w-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2"><ChevronLeft className="h-4 w-4" /></button>
            <Link href="/admin/orders" className="text-xs font-semibold text-brand-700" onClick={() => setCollapsed(true)}>{count} {requireAccept ? "waiting" : "new"} · see all</Link>
            <button type="button" onClick={() => setIndex((x) => (x + 1) % count)} aria-label="Next order" className="tap flex h-8 w-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2"><ChevronRight className="h-4 w-4" /></button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** For a direct UPI order: the bank reference and "Payment received", which confirms the order; "Not received" tells the customer. */
function UpiAcceptBlock({ o, busy, disabled, onConfirm }: { o: AlertOrder; busy: boolean; disabled: boolean; onConfirm: (received: boolean, reference: string) => void }) {
  const [ref, setRef] = React.useState(o.upi_reference ?? "");
  return (
    <div className="w-full rounded-xl border border-line-2 bg-warning-50 p-3">
      <p className="text-sm font-semibold text-ink">UPI payment of {formatINR(o.total, { precise: true })} to confirm</p>
      <p className="mt-0.5 text-xs text-ink-2">{o.upi_claimed_at ? `Customer says paid ${timeAgo(o.upi_claimed_at)}${o.upi_reference ? ` · ref ${o.upi_reference}` : ""}.` : "The customer hasn't said they've paid yet."} Check your bank, then confirm.</p>
      <input value={ref} onChange={(e) => setRef(e.target.value.slice(0, 40))} placeholder="UPI reference / UTR from your bank" aria-label="UPI reference" maxLength={40} className="mt-2 h-11 w-full rounded-md border border-line-2 bg-card px-3 text-sm text-ink" />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button size="md" loading={busy} disabled={disabled || ref.trim().length < 4} onClick={() => onConfirm(true, ref)}><Check className="h-4 w-4" /> Payment received</Button>
        <Button size="md" variant="outline" disabled={disabled} onClick={() => onConfirm(false, ref)}>Not received</Button>
      </div>
    </div>
  );
}
