"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, BellRing, CircleSlash, PowerOff, Wifi, WifiOff, Bike } from "lucide-react";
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
import { isMapsConfigured } from "@/lib/env";
import dynamic from "next/dynamic";

/* Google Maps is fetched only when the waiting screen is shown. */
const MyLocationMap = dynamic(() => import("./my-location-map").then((m) => m.MyLocationMap), { ssr: false, loading: () => <div className="h-44 animate-pulse bg-surface-2" aria-busy /> });

/**
 * Rider home: one state at a time, and that state comes first.
 *   offline                → "You are offline" and one big Go online button
 *   online, nothing to do  → this phone's own place on a small map, "You are online. Waiting for orders."
 *   online, requests open  → the requests, as a list of cards with Accept and Decline
 *   on a delivery          → that delivery: the map, then the sheet with its one next step
 * Today's numbers follow as one compact card (delivered, earned, cash to hand over). The online switch and
 * the connection / GPS line are in the top bar, on every screen.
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

  return (
    <div className="space-y-4">
      <OpenedFromAlert focus={focus} initial={initial} />
      {completed ? <DeliveryComplete completed={completed} onDone={() => { setCompleted(null); void refresh(); }} />
        : current ? (
          <>
            <ActiveDelivery key={current.id} assignment={current} onChanged={() => refresh(true)} onCompleted={(c) => { setCompleted(c); void refresh(true); }} demo={demo}
              switcher={active.length > 1 ? <OrderSwitch active={active} current={current.id} onPick={setPick} /> : undefined} />
            {/* A rider below the limit is offered more orders while on a delivery (0068): the requests are listed here,
                without their own maps (the delivery's map is the one Google map on this screen). */}
            {requests.shown.length > 0 && status === "active" ? <RequestList maps={false} />
            : requests.open > 0 ? <p className="flex items-start gap-2.5 rounded-[20px] bg-card px-4 py-3 text-[15px] font-semibold text-ink-2 shadow-card" role="status"><BellRing className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden />{requests.open === 1 ? t("req.whileBusyOne") : t("req.whileBusy", { n: requests.open })}</p> : null}
          </>
        )
        : status !== "active" ? null
        : !isOnline ? <OfflineCard />
        : requests.shown.length > 0 ? <RequestList />
        : <WaitingCard mapDemo={demo?.map} />}
      <TodayPanel stats={stats} refreshing={refreshing} onRefresh={() => refresh()} />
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
    <section className="rounded-[24px] bg-card px-5 pb-5 pt-6 text-center shadow-card" aria-live="polite">
      <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-surface-2 text-ink-3" aria-hidden><PowerOff className="h-9 w-9" /></span>
      <h2 className="mt-3 font-display text-[24px] font-extrabold leading-tight text-ink">{t("home.offlineTitle")}</h2>
      <p className="mx-auto mt-1 max-w-xs text-[16px] text-ink-2">{t("home.offlineBody")}</p>
      <GoOnlineButton className="mt-5" />
      <p className="mt-3 text-[14px] text-ink-3">{t("home.offlineGps")}</p>
    </section>
  );
}

/**
 * Online with nothing to do: this phone's own GPS fix on a small map (or, in words, why it cannot be shown),
 * then that the rider is online, and truthfully how a new order will reach this phone.
 */
function WaitingCard({ mapDemo }: { /** Development preview only. */ mapDemo?: ActiveDeliveryDemo["map"] }) {
  const { t } = useT();
  const realtime = useRiderStore((s) => s.realtime);
  const live = realtime === "live";
  const hasMap = mapDemo ? mapDemo !== "nokey" : isMapsConfigured();
  return (
    <section className="overflow-hidden rounded-[24px] bg-card shadow-card" aria-live="polite">
      {hasMap ? <MyLocationMap className="h-44" demo={mapDemo} /> : null}
      <div className="px-5 pb-5 pt-5">
        <div className="flex items-center gap-3.5">
          {/* A soft "listening" pulse only while the live channel really is live; still for a rider who asked for less motion. */}
          <span className="relative flex h-14 w-14 shrink-0 items-center justify-center" aria-hidden>
            {live ? <span className="absolute inset-0 rounded-full bg-brand-100 motion-safe:animate-ping motion-safe:[animation-duration:2.4s]" /> : null}
            <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-brand-600 text-white"><Bike className="h-6 w-6" /></span>
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[22px] font-extrabold leading-tight text-ink">{t("home.waitingTitle")}</h2>
            <p className="text-[16px] font-semibold text-ink-2">{t("home.waitingBody")}</p>
          </div>
        </div>
        <p className={cn("mt-4 flex items-start gap-2 rounded-2xl px-3 py-2.5 text-[14px] font-semibold", live ? "bg-surface-2 text-ink-2" : "bg-warning-50 text-warning")}>
          {live ? <Wifi className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden /> : <WifiOff className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden />}
          <span>{live ? t("home.waitingLive") : t("home.waitingPolling")}</span>
        </p>
        {hasMap ? null : <p className="mt-2 px-1 text-[13px] text-ink-3">{t("map.myNoKey")}</p>}
      </div>
    </section>
  );
}

/**
 * Today at a glance, as one compact card: deliveries completed, money earned, cash to hand over. Each figure
 * opens its own tab. Every figure is the server's (`rider_stats`); when they did not load the card says so
 * with a Refresh button instead of showing zeros.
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
  const cell = "flex min-h-[68px] min-w-0 flex-col justify-center px-3 py-1 select-none first:pl-0 last:pr-0 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600";
  const figure = "block truncate font-display text-[22px] font-extrabold leading-tight tabular";
  const label = "mt-0.5 block text-[13px] font-semibold leading-tight text-ink-3";
  return (
    <section aria-labelledby="today-title" className="rounded-[22px] bg-card px-4 pb-3 pt-2 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <h2 id="today-title" className="font-display text-[16px] font-extrabold text-ink">{t("home.today")}</h2>
        <button type="button" onClick={onRefresh} disabled={refreshing} aria-label={t("common.refresh")} className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3 active:bg-surface-2 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-brand-600">
          <RefreshCw className={cn("h-5 w-5", refreshing && "motion-safe:animate-spin")} aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-3 divide-x divide-line">
        <Link href="/rider/deliveries" className={cell}>
          <span className={cn(figure, "text-ink")}>{stats.today_deliveries}</span>
          <span className={label}>{t("home.statDelivered")}</span>
        </Link>
        <Link href="/rider/earnings" className={cell}>
          <span className={cn(figure, "text-success")}>{formatINR(stats.today_earnings)}</span>
          <span className={label}>{t("home.statEarned")}</span>
        </Link>
        <Link href="/rider/earnings" className={cell}>
          <span className={cn(figure, cashDue > 0 ? "text-saffron-700" : "text-ink-2")}>{cashDue > 0 ? formatINR(cashDue) : t("home.statNoCash")}</span>
          <span className={label}>{t("home.statCash")}</span>
        </Link>
      </div>
    </section>
  );
}

/** Two (or more) orders on hand: one segment per order at the top of the delivery sheet; the chosen one is the screen below it. */
function OrderSwitch({ active, current, onPick }: { active: RiderAssignment[]; current: string; onPick: (id: string) => void }) {
  const { t } = useT();
  return (
    <div>
      <p className="px-1 text-[13px] font-bold text-ink-3">{t("multi.onHand", { n: active.length })}</p>
      <div role="tablist" aria-label={t("multi.onHand", { n: active.length })} className="mt-1.5 grid grid-flow-col auto-cols-fr gap-1 rounded-[18px] bg-surface-2 p-1">
        {active.map((x) => {
          const on = x.id === current;
          return (
            <button key={x.id} type="button" role="tab" aria-selected={on} onClick={() => onPick(x.id)}
              className={cn("min-h-12 min-w-0 rounded-[14px] px-3 py-1.5 text-left select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600", on ? "bg-brand-600 text-white shadow-sm" : "text-ink active:bg-line")}>
              <span className="block truncate text-[15px] font-extrabold tabular">#{x.order.order_number.slice(-4)}</span>
              <span className={cn("block truncate text-[12px] font-semibold", on ? "text-white/90" : "text-ink-3")}>{x.status === "picked_up" ? t("multi.toCustomer") : t("multi.toWarehouse")}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
