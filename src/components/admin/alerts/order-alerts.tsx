"use client";
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, MapPin } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { realtimeTopic } from "@/lib/realtime-topic";
import { nudgeLiveRefresh } from "@/components/admin/kit/live-list";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { useNow } from "@/components/rider/use-now";
import { useRinger } from "@/lib/alerts/use-ringer";
import { announceAlertsChanged, useSnoozed } from "@/lib/alerts/use-snoozed";
import { shouldRing, type AlertFeed, type AlertOrder, type AlertPolicy } from "@/lib/alerts/types";
import { acceptOrderAction, deliverPendingPushAction } from "@/lib/actions/alerts";
import { readOrderAlerts } from "@/lib/live-reads";
import { confirmUpiOrderPaymentAction } from "@/lib/actions/upi";
import { PAYMENT_METHOD_LABEL } from "@/lib/order-status";
import type { Notification } from "@/types/app";
import type { Tables } from "@/types/database";
import type { PushConfig } from "@/components/alerts/alert-setup";
import { cn, formatINR, timeAgo } from "@/lib/utils";
import { AlertCard, AlertPill, type RingerView } from "./alert-card";

/**
 * Incoming-order alerts for the admin dashboard. The server feed (admin_order_alerts) is the single
 * truth: it is re-read on every Realtime change to orders, on a timer, and whenever the tab comes back,
 * so retries, reconnects and several tabs all converge on the same list and nothing rings twice for one
 * order. Ringing follows the configured policy; accepting, cancelling or the ring timeout stops it.
 * Muting only silences; it never accepts or hides the order.
 */
export function OrderAlerts({ userId, push, onPolicy, onCount }: { userId: string; push: PushConfig; /** The ring policy and server clock, whenever the feed reports them. */ onPolicy: (p: AlertPolicy) => void; onCount: (n: number) => void }) {
  const router = useRouter();
  const ringer = useRinger();
  const { setRinging, ping, courier } = ringer;
  const now = useNow();
  const [feed, setFeed] = React.useState<AlertFeed | null>(null);
  const [offset, setOffset] = React.useState(0);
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
      const ahead = new Date(r.data.now).getTime() - Date.now();
      setOffset(ahead);
      onPolicy({ offset: ahead, ring_seconds: r.data.ring_seconds, reminder_seconds: r.data.reminder_seconds });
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
  }, [onPolicy]);

  const { snoozed, toggle: snooze } = useSnoozed(load);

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
        if (["dispatch_no_rider", "order_unattended", "rider_arrived", "exception_expired", "exception_resolved", "refund_due", "delivery_failed", "rider_unreachable", "order_cancelled"].includes(n.type)) {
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

  const count = orders.length;
  React.useEffect(() => { onCount(count); }, [count, onCount]);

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
      announceAlertsChanged();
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
      announceAlertsChanged();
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
  ringer: RingerView;
  /** From the feed: false = no-accept mode, the button only dismisses. */ requireAccept?: boolean;
  snoozed: Set<string>; loadError: string | null; busy: string | null; accept: (o: AlertOrder) => void | Promise<void>; confirmUpi?: (o: AlertOrder, received: boolean, reference: string) => void | Promise<void>; snooze: (id: string) => void; setIndex: React.Dispatch<React.SetStateAction<number>>;
};

/** The popup itself, free of data fetching so it can be rendered with fixture data. */
export function OrderAlertView(p: OrderAlertViewProps) {
  const { collapsed, setCollapsed, count, live, o, i, ageSec, ringingThis, ringer, snoozed, loadError, busy, accept, confirmUpi, snooze, setIndex } = p;
  const requireAccept = p.requireAccept !== false;
  const pathname = usePathname();
  if (collapsed) {
    const what = requireAccept ? (count === 1 ? "order waiting" : "orders waiting") : (count === 1 ? "new order" : "new orders");
    return <AlertPill live={live} label={`${count} ${what}`} ariaLabel={`${count} ${requireAccept ? "unaccepted" : "new"} ${count === 1 ? "order" : "orders"}, open`} onOpen={() => setCollapsed(false)} />;
  }

  const onThisOrder = pathname === `/admin/orders/${o.id}`;
  const age = ageSec < 60 ? `${ageSec}s ago` : `${Math.floor(ageSec / 60)} min ago`;
  const badge = o.upi_pending ? "UPI to check" : requireAccept && o.status === "placed" ? "Accept" : null;
  return (
    <AlertCard id="order-alert" kind="order" title={<><span className="sr-only">New order </span>{o.order_number}</>} ringing={ringingThis} ringer={ringer} muted={snoozed.has(o.id)} onMute={() => snooze(o.id)}
      onMinimise={() => setCollapsed(true)} open={onThisOrder ? null : { href: `/admin/orders/${o.id}`, onClick: () => setCollapsed(true) }} error={loadError}
      pager={count > 1 ? { href: "/admin/orders", label: `${count} ${requireAccept ? "waiting" : "new"} · see all`, step: (by) => setIndex((x) => (Math.min(x, count - 1) + by + count) % count) } : null}
      actions={o.upi_pending ? <UpiAcceptBlock key={o.id} o={o} busy={busy === o.id} disabled={busy !== null} onConfirm={(received, ref) => void confirmUpi?.(o, received, ref)} />
        : <Button size="md" loading={busy === o.id} disabled={busy !== null} onClick={() => accept(o)} className="h-12 flex-1 rounded-xl text-[15px]"><Check className="h-4 w-4" /> {requireAccept ? "Accept order" : "Got it"}</Button>}>
      <p className="mt-0.5 truncate text-[13px] text-ink-2">
        {badge ? <span className={cn("mr-1.5 rounded-full px-1.5 py-0.5 align-[1px] text-[10px] font-bold uppercase tracking-wide", o.upi_pending ? "bg-warning-50 text-warning" : "bg-brand-50 text-brand-700")}>{badge}</span> : null}
        <span className="font-bold text-ink">{formatINR(o.total)}</span> · {o.item_count} {o.item_count === 1 ? "item" : "items"} · {o.payment_method === "cod" ? "COD" : PAYMENT_METHOD_LABEL[o.payment_method]}{o.delivery_type === "express" ? " · Express" : o.delivery_type === "scheduled" ? " · Scheduled" : ""}
      </p>
      <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-ink-3"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{o.area || o.city || "Area not set"}</span><span aria-hidden>·</span><span className="shrink-0">{age}</span>{count > 1 ? <span className="shrink-0">· {i + 1}/{count}</span> : null}</p>
    </AlertCard>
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
