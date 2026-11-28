"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, BellRing, ChevronRight, CircleSlash, PowerOff, Wifi, WifiOff, CircleCheck, Banknote, Wallet, Bike } from "lucide-react";
import type { RiderAssignment } from "@/types/app";
import { type RiderHomeData } from "@/lib/actions/rider";
import { readRiderHome } from "@/lib/live-reads";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { cn, formatINR } from "@/lib/utils";
import { useRiderStore } from "./rider-store";
import { ActiveDelivery, DeliveryComplete, type ActiveDeliveryDemo, type CompletedDelivery } from "./active-delivery";
import { RequestList, useRequests } from "./offer-alert";
import { GoOnlineButton } from "./online-toggle";
import { useT } from "@/lib/rider-i18n";
import dynamic from "next/dynamic";

/* Google Maps is fetched only when the waiting screen is shown. */
const MyLocationMap = dynamic(() => import("./my-location-map").then((m) => m.MyLocationMap), { ssr: false, loading: () => <div className="mt-5 h-48 animate-pulse rounded-2xl bg-surface-2" aria-busy /> });

/**
 * Rider home: one state at a time, top to bottom.
 *   offline                → "You are offline" and one big Go online button
 *   online, nothing to do  → "You are online. Waiting for orders."
 *   online, requests open  → the requests, as a list of cards with Accept and Decline
 *   on a delivery          → only that delivery, with its one next step
 * Today's numbers are two tinted tiles (completed, earned) and a wallet row (cash to hand over). On the calm
 * screens (offline, waiting) they lead, as in a driver app's home; when there is a request or a delivery to act
 * on, that comes first and the numbers follow it. The online switch is in the top bar.
 */
export function RiderHome({ initial, focus = null, demo }: { initial: RiderHomeData; /** Assignment id from a notification link (`/rider?a=`). */ focus?: string | null; /** Development preview only. */ demo?: ActiveDeliveryDemo }) {
  const { t } = useT();
  const storeStats = useRiderStore((s) => s.stats);
  const setStats = useRiderStore((s) => s.setStats);
  const setActiveDelivery = useRiderStore((s) => s.setActiveDelivery);
  const version = useRiderStore((s) => s.assignmentsVersion);
  const realtime = useRiderStore((s) => s.realtime);
  const isOnline = useRiderStore((s) => s.isOnline);
  const status = useRiderStore((s) => s.rider?.status ?? "active");
  const stats = storeStats ?? initial.stats;
  const requests = useRequests();

  const [active, setActive] = React.useState<RiderAssignment[]>(initial.active);
  const [completed, setCompleted] = React.useState<CompletedDelivery | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  const [seen, setSeen] = React.useState(initial);
  if (seen !== initial) { setSeen(initial); setActive(initial.active); }
  React.useEffect(() => { setStats(initial.stats); setActiveDelivery(initial.active.length > 0); }, [initial, setStats, setActiveDelivery]);

  const refresh = React.useCallback(async (quiet = false) => {
    if (demo) return;
    if (!quiet) setRefreshing(true);
    // Read from the browser (src/lib/live-reads.ts): the home refreshes on a timer and on every change.
    const r = await readRiderHome();
    if (!quiet) setRefreshing(false);
    if (!r.ok) { if (!quiet) toast.error(r.error); return; }
    setStats(r.data.stats); setActive(r.data.active); setActiveDelivery(r.data.active.length > 0);
  }, [setStats, setActiveDelivery, demo]);

  const firstRef = React.useRef(true);
  React.useEffect(() => { if (firstRef.current) { firstRef.current = false; return; } void refresh(true); }, [version, refresh]);
  React.useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") void refresh(true); }, realtime === "live" ? 120_000 : 20_000);
    return () => clearInterval(id);
  }, [refresh, realtime]);

  // Up to rider_max_active_orders at once (0068): the rider picks which one the screen shows.
  const [pick, setPick] = React.useState<string | null>(null);
  const current = active.find((x) => x.id === pick) ?? active[0] ?? null;
  // Nothing to act on: the day's numbers lead. Something to act on: it leads, the numbers follow.
  const calm = !completed && !current && (status !== "active" || !isOnline || requests.shown.length === 0);
  const today = <TodayPanel stats={stats} refreshing={refreshing} onRefresh={() => refresh()} />;

  return (
    <div className="space-y-5">
      <OpenedFromAlert focus={focus} initial={initial} />
      {calm ? today : null}
      {completed ? <DeliveryComplete completed={completed} onDone={() => { setCompleted(null); void refresh(); }} />
        : current ? (
          <>
            {active.length > 1 ? <OrderSwitch active={active} current={current.id} onPick={setPick} /> : null}
            <ActiveDelivery key={current.id} assignment={current} onChanged={() => refresh(true)} onCompleted={(c) => { setCompleted(c); void refresh(true); }} demo={demo} />
            {/* A rider below the limit is offered more orders while on a delivery (0068): the requests are listed here. */}
            {requests.shown.length > 0 && status === "active" ? <RequestList />
            : requests.open > 0 ? <p className="flex items-start gap-2.5 rounded-[20px] bg-card px-4 py-3 text-[15px] font-semibold text-ink-2 shadow-card" role="status"><BellRing className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden />{requests.open === 1 ? t("req.whileBusyOne") : t("req.whileBusy", { n: requests.open })}</p> : null}
          </>
        )
        : status !== "active" ? null
        : !isOnline ? <OfflineCard />
        : requests.shown.length > 0 ? <RequestList />
        : <WaitingCard />}
      {calm ? null : today}
    </div>
  );
}

/**
 * The app was opened from a notification about one delivery. An open request is already in the list and an
 * accepted delivery is the card on screen, so those need nothing here. Only a delivery that is no longer this
 * rider's gets a line saying so, once; the address is then cleaned so a refresh does not repeat it. Decided
 * from the server's own lists, never from the link.
 */
function OpenedFromAlert({ focus, initial }: { focus: string | null; initial: RiderHomeData }) {
  const { t } = useT();
  const router = useRouter();
  const [handled, setHandled] = React.useState<string | null>(null);
  const isOffer = Boolean(focus && initial.offers.some((o) => o.id === focus));
  const isActive = Boolean(focus && initial.active.some((o) => o.id === focus));
  const gone = Boolean(focus) && !isOffer && !isActive;
  React.useEffect(() => {
    if (focus && (isOffer || isActive)) router.replace("/rider", { scroll: false });
  }, [focus, isOffer, isActive, router]);
  if (!gone || handled === focus) return null;
  const dismiss = () => { setHandled(focus); router.replace("/rider", { scroll: false }); };
  return (
    <section role="status" className="rounded-[24px] bg-card p-4 shadow-card motion-safe:animate-slide-up">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-3" aria-hidden><CircleSlash className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[17px] font-extrabold text-ink">{t("link.goneTitle")}</p>
          <p className="mt-0.5 text-[15px] text-ink-2">{t("link.goneBody")}</p>
        </div>
      </div>
      <Button size="lg" variant="outline" fullWidth className="mt-3 h-12 rounded-2xl text-[16px]" onClick={dismiss}>{t("link.dismiss")}</Button>
    </section>
  );
}

/** Offline: one sentence and one big button. */
function OfflineCard() {
  const { t } = useT();
  return (
    <section className="rounded-[24px] bg-card px-5 pb-5 pt-7 text-center shadow-card" aria-live="polite">
      <span className="relative mx-auto flex h-24 w-24 items-center justify-center" aria-hidden>
        <span className="absolute inset-0 rounded-full bg-surface-2" />
        <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-card text-ink-3 shadow-card"><PowerOff className="h-8 w-8" /></span>
      </span>
      <h2 className="mt-4 font-display text-[24px] font-extrabold leading-tight text-ink">{t("home.offlineTitle")}</h2>
      <p className="mx-auto mt-1 max-w-xs text-[16px] text-ink-2">{t("home.offlineBody")}</p>
      <GoOnlineButton className="mt-5" />
      <p className="mt-3 text-[14px] text-ink-3">{t("home.offlineGps")}</p>
    </section>
  );
}

/** Online with nothing to do: says so, and says truthfully how a new order will reach this phone. */
function WaitingCard() {
  const { t } = useT();
  const realtime = useRiderStore((s) => s.realtime);
  const live = realtime === "live";
  return (
    <section className="rounded-[24px] bg-card px-5 pb-6 pt-7 text-center shadow-card" aria-live="polite">
      {/* A soft "listening" pulse only while the live channel really is live; still for a rider who asked for less motion. */}
      <span className="relative mx-auto flex h-28 w-28 items-center justify-center" aria-hidden>
        {live ? <span className="absolute inset-0 rounded-full bg-brand-100 opacity-70 motion-safe:animate-ping motion-safe:[animation-duration:2.4s]" /> : null}
        <span className="absolute inset-2 rounded-full bg-brand-50" />
        <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-brand-600 text-white shadow-[0_10px_24px_-10px_var(--color-brand-600)]"><Bike className="h-8 w-8" /></span>
      </span>
      <h2 className="mt-4 font-display text-[24px] font-extrabold leading-tight text-ink">{t("home.waitingTitle")}</h2>
      <p className="mt-1 text-[18px] font-semibold text-ink-2">{t("home.waitingBody")}</p>
      <p className={cn("mx-auto mt-4 flex max-w-xs items-start justify-center gap-2 rounded-2xl px-3 py-2.5 text-left text-[14px] font-semibold", live ? "bg-surface-2 text-ink-2" : "bg-warning-50 text-warning")}>
        {live ? <Wifi className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden /> : <WifiOff className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden />}
        <span>{live ? t("home.waitingLive") : t("home.waitingPolling")}</span>
      </p>
      <MyLocationMap className="mt-5 h-48" />
    </section>
  );
}

/**
 * Today at a glance: two tinted tiles (deliveries completed, money earned) and a wallet row with the cash to
 * hand over, which opens Earnings. Every figure is the server's (`rider_stats`); when they did not load the
 * panel says so with a Refresh button instead of showing zeros.
 */
function TodayPanel({ stats, refreshing, onRefresh }: { stats: RiderHomeData["stats"]; refreshing: boolean; onRefresh: () => void }) {
  const { t } = useT();
  if (!stats) {
    return (
      <section className="flex items-center justify-between gap-3 rounded-[20px] bg-card px-4 py-3 shadow-card" role="status">
        <p className="min-w-0 text-[15px] text-ink-2">{t("home.statsFailed")}</p>
        <Button variant="outline" className="h-11 shrink-0 rounded-xl" loading={refreshing} onClick={onRefresh}><RefreshCw className="h-4 w-4" aria-hidden /> {t("common.refresh")}</Button>
      </section>
    );
  }
  const cashDue = Number(stats.cash_due ?? stats.cod_in_hand ?? 0);
  const tile = "flex min-h-[132px] min-w-0 flex-col rounded-[22px] p-4 select-none active:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600";
  const icon = "flex h-10 w-10 items-center justify-center rounded-full bg-card shadow-sm";
  return (
    <section aria-labelledby="today-title" className="space-y-3">
      <div className="flex items-center justify-between gap-3 pl-1">
        <h2 id="today-title" className="font-display text-[18px] font-extrabold text-ink">{t("home.today")}</h2>
        <button type="button" onClick={onRefresh} disabled={refreshing} aria-label={t("common.refresh")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card text-ink-3 shadow-card active:bg-surface-2 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-brand-600">
          <RefreshCw className={cn("h-5 w-5", refreshing && "motion-safe:animate-spin")} aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Link href="/rider/deliveries" className={cn(tile, "bg-success-50")}>
          <span className={cn(icon, "text-success")} aria-hidden><CircleCheck className="h-5 w-5" strokeWidth={2.4} /></span>
          <span className="mt-auto pt-3 font-display text-[30px] font-extrabold leading-none tabular text-ink">{stats.today_deliveries}</span>
          <span className="mt-1 text-[14px] font-semibold leading-tight text-ink-2">{t("home.completedToday")}</span>
        </Link>
        <Link href="/rider/earnings" className={cn(tile, "bg-brand-50")}>
          <span className={cn(icon, "text-brand-700")} aria-hidden><Banknote className="h-5 w-5" strokeWidth={2.2} /></span>
          <span className="mt-auto truncate pt-3 font-display text-[28px] font-extrabold leading-none tabular text-ink">{formatINR(stats.today_earnings)}</span>
          <span className="mt-1 text-[14px] font-semibold leading-tight text-ink-2">{t("home.todayEarned")}</span>
        </Link>
      </div>
      <Link href="/rider/earnings" className="flex min-h-[68px] items-center gap-3 rounded-[22px] bg-card px-4 py-3 shadow-card select-none active:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-saffron-50 text-saffron-700" aria-hidden><Wallet className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-ink-3">{t("home.cashToHandOverShort")}</span>
          <span className={cn("block font-display text-[20px] font-extrabold leading-tight tabular", cashDue > 0 ? "text-saffron-700" : "text-ink")}>{cashDue > 0 ? formatINR(cashDue) : <span className="text-[16px] font-bold text-ink-2">{t("home.cashNothing")}</span>}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[14px] font-bold text-brand-700">{t("home.view")}<ChevronRight className="h-4.5 w-4.5" aria-hidden /></span>
      </Link>
    </section>
  );
}

/** Two (or more) orders on hand: one chip per order, the chosen one drawn on the screen below. */
function OrderSwitch({ active, current, onPick }: { active: RiderAssignment[]; current: string; onPick: (id: string) => void }) {
  const { t } = useT();
  return (
    <div className="space-y-2">
      <p className="px-1 text-[14px] font-bold text-ink-2">{t("multi.onHand", { n: active.length })}</p>
      <div role="tablist" aria-label={t("multi.onHand", { n: active.length })} className="grid grid-flow-col auto-cols-fr gap-2">
        {active.map((x) => {
          const on = x.id === current;
          return (
            <button key={x.id} type="button" role="tab" aria-selected={on} onClick={() => onPick(x.id)}
              className={cn("min-w-0 rounded-2xl px-3 py-2.5 text-left shadow-card select-none", on ? "bg-brand-600 text-white" : "bg-card text-ink active:bg-surface-2")}>
              <span className="block truncate text-[15px] font-extrabold tabular">#{x.order.order_number.slice(-4)}</span>
              <span className={cn("block truncate text-[13px] font-semibold", on ? "text-white/85" : "text-ink-3")}>{x.status === "picked_up" ? t("multi.toCustomer") : t("multi.toWarehouse")}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
