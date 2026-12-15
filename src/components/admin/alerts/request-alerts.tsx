"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clock, Inbox } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { realtimeTopic } from "@/lib/realtime-topic";
import { isUuid, subscribeLive } from "@/lib/realtime/live";
import { nudgeLiveRefresh } from "@/components/admin/kit/live-list";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { useNow } from "@/components/rider/use-now";
import { useRinger } from "@/lib/alerts/use-ringer";
import { announceAlertsChanged, useSnoozed } from "@/lib/alerts/use-snoozed";
import { shouldRing, type AlertPolicy, type AlertRequest } from "@/lib/alerts/types";
import { acknowledgeRequestAlertAction } from "@/lib/actions/alerts";
import { readRequestAlerts } from "@/lib/live-reads";
import { KIND_LABEL } from "@/lib/service-requests";
import type { Notification } from "@/types/app";
import { formatTime } from "@/lib/utils";
import { AlertCard, AlertPill, type RingerView } from "./alert-card";

const requestHref = (id: string) => `/admin/requests?view=${id}`;

/**
 * Rings for a new service request on every admin screen, by the order alerts' rules: the same ringtone,
 * mute, one-tab-rings lock and ring time (`policy` is what the order feed reported, server clock included).
 *
 * The request's own database function writes one notification per admin, and Realtime delivers that row;
 * the feed is then read again, and also every 30 s, on reconnect and when the tab or network returns, so a
 * request Realtime missed still rings. Whether it rings is decided by the request's age, so a refresh does
 * not start it over and an old one stays silent. Got it and View request mark the notification read (it
 * goes on all this admin's devices); a request whose status is changed by anyone goes too. One that
 * nobody answered stays on screen, silent, after the ring time: unlike an order it is confirmed by nobody else.
 */
export function RequestAlerts({ userId, policy, onCount }: { userId: string; policy: AlertPolicy | null; onCount: (n: number) => void }) {
  const router = useRouter();
  const ringer = useRinger();
  const { setRinging } = ringer;
  const now = useNow();
  const [requests, setRequests] = React.useState<AlertRequest[]>([]);
  const [collapsed, setCollapsed] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const version = React.useRef<string | null>(null);
  const seen = React.useRef<Set<string>>(new Set());
  /** Acknowledged here; hidden at once, whatever a read already on its way answers. */
  const done = React.useRef<Set<string>>(new Set());

  const load = React.useCallback(async () => {
    const r = await readRequestAlerts(userId);
    if (!r.ok) { setLoadError(r.error); return; }
    setLoadError(null);
    const open = r.data.requests.filter((x) => !done.current.has(x.id));
    setRequests(open);
    const fresh = open.filter((x) => !seen.current.has(x.id));
    fresh.forEach((x) => seen.current.add(x.id));
    if (fresh.length) { setCollapsed(false); setIndex(0); } // newest first: the one that rings is the one shown
    // A request arrived or was handled (here, in another tab, by another admin): the list, the New count and
    // the sidebar badge on the page behind catch up. Not on the first read, which the server has just drawn.
    if (version.current !== null && version.current !== r.data.version) nudgeLiveRefresh(500);
    version.current = r.data.version;
  }, [userId]);
  const { snoozed, toggle } = useSnoozed(load);

  React.useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(load, 30_000);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", load);
    return () => { clearTimeout(first); clearInterval(id); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", load); };
  }, [load]);

  React.useEffect(() => {
    if (!isUuid(userId)) return;
    const supabase = createClient();
    let t: ReturnType<typeof setTimeout> | null = null;
    const bump = (payload: { new: unknown }) => {
      if ((payload.new as Notification).type !== "service_request") return;
      if (t) clearTimeout(t);
      t = setTimeout(() => { void load(); }, 200);
    };
    const mine = { schema: "public", table: "notifications", filter: `user_id=eq.${userId}` };
    const ch = supabase.channel(realtimeTopic("admin-request-alerts"))
      .on("postgres_changes", { event: "INSERT", ...mine }, bump)
      // Read on another device of this account: stop here as well.
      .on("postgres_changes", { event: "UPDATE", ...mine }, bump);
    const stop = subscribeLive(ch, { onCatchUp: () => { void load(); } });
    return () => { stop(); void supabase.removeChannel(ch); if (t) clearTimeout(t); };
  }, [load, userId]);

  // `now` is 0 until the shared clock's first tick, and there is no policy before the order feed's first answer.
  const serverNow = now && policy ? now + policy.offset : 0;
  const rings = (r: AlertRequest) => Boolean(policy && serverNow && !snoozed.has(r.id) && shouldRing(r, policy, serverNow));
  const live = requests.some(rings);
  React.useEffect(() => { setRinging(live); }, [live, setRinging]);
  React.useEffect(() => () => setRinging(false), [setRinging]);
  const count = requests.length;
  React.useEffect(() => { onCount(count); }, [count, onCount]);

  // The popup lets go (and stops ringing) the moment it is tapped; a refusal brings it back with the reason.
  const acknowledge = async (r: AlertRequest) => {
    if (done.current.has(r.id)) return;
    done.current.add(r.id);
    setRequests((cur) => cur.filter((x) => x.id !== r.id));
    const failed = (why: string) => { done.current.delete(r.id); toast.error("Could not save", why); void load(); };
    try {
      const res = await acknowledgeRequestAlertAction(r.notification_id);
      if (!res.ok) { failed(res.error); return; }
      announceAlertsChanged();
      nudgeLiveRefresh(500); // the bell's unread count
    } catch { failed("Check your connection and try again."); }
  };

  if (!count) return null;
  const i = Math.min(index, count - 1);
  const r = requests[i]!;
  return <RequestAlertView collapsed={collapsed} setCollapsed={setCollapsed} count={count} i={i} r={r} live={live} ringingThis={rings(r)} ringer={ringer} muted={snoozed.has(r.id)} loadError={loadError}
    ageSec={serverNow ? Math.max(0, Math.round((serverNow - new Date(r.created_at).getTime()) / 1000)) : null}
    onMute={() => toggle(r.id)} onGotIt={() => void acknowledge(r)} onView={() => { setCollapsed(true); void acknowledge(r); router.push(requestHref(r.id)); }} step={(by) => setIndex((i + by + count) % count)} />;
}

export type RequestAlertViewProps = {
  collapsed: boolean; setCollapsed: (v: boolean) => void; count: number; i: number; r: AlertRequest; live: boolean; ringingThis: boolean; ringer: RingerView; muted: boolean; loadError: string | null;
  /** Null until the server's clock is known. */ ageSec: number | null;
  onMute: () => void; onGotIt: () => void; onView: () => void; step: (by: 1 | -1) => void;
};

/** The popup itself, free of data fetching so it can be rendered with fixture data. */
export function RequestAlertView({ collapsed, setCollapsed, count, i, r, live, ringingThis, ringer, muted, loadError, ageSec, onMute, onGotIt, onView, step }: RequestAlertViewProps) {
  if (collapsed) {
    const label = `${count} new ${count === 1 ? "request" : "requests"}`;
    return <AlertPill live={live} icon={Inbox} label={label} ariaLabel={`${label}, open`} onOpen={() => setCollapsed(false)} />;
  }
  const age = ageSec === null ? null : ageSec < 60 ? `${ageSec}s ago` : ageSec < 3600 ? `${Math.floor(ageSec / 60)} min ago` : `${Math.floor(ageSec / 3600)} hr ago`;
  return (
    <AlertCard id="request-alert" kind="request" icon={Inbox} title={<><span className="sr-only">New service request </span>{r.request_number}</>} ringing={ringingThis} ringer={ringer} muted={muted} onMute={onMute}
      onMinimise={() => setCollapsed(true)} error={loadError} pager={count > 1 ? { href: "/admin/requests", label: `${count} new · see all`, step } : null}
      actions={<>
        <Link href={requestHref(r.id)} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onView(); }}
          className="tap flex h-12 flex-1 items-center justify-center rounded-xl border border-line-2 bg-card text-[15px] font-semibold text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-600">View request</Link>
        <Button size="md" onClick={onGotIt} className="h-12 flex-1 rounded-xl text-[15px]"><Check className="h-4 w-4" /> Got it</Button>
      </>}>
      <p className="mt-0.5 truncate text-[13px] text-ink-2">
        <span className="font-bold text-ink">{KIND_LABEL[r.kind] ?? "Service request"}</span> · {r.customer_name}
      </p>
      <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-ink-3"><Clock className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="shrink-0">{formatTime(r.created_at)}</span>{age ? <span className="shrink-0">· {age}</span> : null}{count > 1 ? <span className="shrink-0">· {i + 1}/{count}</span> : null}{r.urgency === "asap" ? <span className="ml-1 shrink-0 rounded-full bg-warning-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning">Urgent</span> : null}</p>
    </AlertCard>
  );
}
