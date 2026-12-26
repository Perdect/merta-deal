"use client";
import * as React from "react";
import dynamic from "next/dynamic";
import { lineOptionsText } from "@/lib/cake";
import { Check, Phone, PhoneOff, Navigation, Banknote, MessageSquareText, ChevronRight, ChevronDown, Clock, IndianRupee, ExternalLink, MapPinOff, MapPin, Route, PackageX } from "lucide-react";
import type { RiderAssignment } from "@/types/app";
import { pickupAction, reportFailedDeliveryAction, riderArrivedAction, type FailedDeliveryReason } from "@/lib/actions/rider";
import { PaymentLine } from "./payment-status";
import { HelpRow } from "./help-row";
import { DeliveryOtpStep, type ActiveDeliveryDemo, type CompletedDelivery } from "./delivery-otp-step";
import { PickupScan } from "./pickup-scan";
import { DeliverySheet, useFillHeight } from "./delivery-sheet";
import { BottomSheet } from "@/components/ui/overlay";
import { Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/states";
import { toast } from "@/components/ui/toast";
import { cn, formatINR, formatTime, haversineKm } from "@/lib/utils";
import { useRiderStore } from "./rider-store";
import { useNow } from "./use-now";
import { addressLines, customerOf, formatKm, navigateUrl } from "./rider-utils";
import { useT, type TKey } from "@/lib/rider-i18n";
import { isMapsConfigured } from "@/lib/env";
import { useRoadRoute } from "@/components/shop/tracking/road-route";
import { primeNavVoice, unlockNavVoice } from "./nav-voice";

/* Google Maps is drawn in the browser only, and only with an active delivery. One Google map at a time: the
   step's map is put away while the full-screen navigation is open. */
const RiderNavigation = dynamic(() => import("./rider-navigation").then((m) => m.RiderNavigation), { ssr: false });
const DeliveryMapPanel = dynamic(() => import("./delivery-map").then((m) => m.DeliveryMapPanel), { ssr: false, loading: () => <div className="h-[26dvh] min-h-[176px] w-full animate-pulse bg-surface-2" aria-busy /> });

/**
 * Three steps mapped onto the backend:
 *   accepted                                  → Collect the order   (rider_pickup / scan → picked_up)
 *   picked_up + not yet at the customer       → Go to customer
 *   picked_up + arrived_customer_at           → Complete with OTP   (verify_delivery_otp → delivered)
 * The delivery OTP is asked for by the "Send OTP" tap on the last step (0077; on arrival before it); this app
 * is told how that went and never the code. The OTP step itself is `DeliveryOtpStep` (./delivery-otp-step).
 * The assignment status is the database's. "Reached" is recorded by rider_mark_arrived and read back from
 * the assignment (0051); until that migration is live the tap is also remembered on this phone.
 */
// Three steps since 24 Dec 2026 (owner: "no need to say I am at the warehouse"): an accepted delivery opens on
// "Collect the order", and the only arrival this app reports is the one at the customer.
type Step = "collect" | "to_customer" | "otp";
const STEPS: { key: Step; label: TKey }[] = [
  { key: "collect", label: "step.collect" },
  { key: "to_customer", label: "step.toCustomer" },
  { key: "otp", label: "step.otp" },
];
type Reached = "customer";
const reachedKey = (id: string) => `md_rider_reached:${id}`;
const readReached = (id: string): Reached | null => { try { return (sessionStorage.getItem(reachedKey(id)) as Reached | null) ?? null; } catch { return null; } };
const writeReached = (id: string, r: Reached | null) => { try { if (r) sessionStorage.setItem(reachedKey(id), r); else sessionStorage.removeItem(reachedKey(id)); } catch { /* per-device convenience only */ } };
const subscribeStorage = (cb: () => void) => { window.addEventListener("storage", cb); return () => window.removeEventListener("storage", cb); };
function useRememberedReached(id: string): Reached | null {
  return React.useSyncExternalStore(subscribeStorage, () => readReached(id), () => null);
}

export type { ActiveDeliveryDemo, CompletedDelivery };

export function currentStep(a: RiderAssignment, remembered: Reached | null, local: { key: string; reached: Reached } | null): Step {
  if (a.status === "picked_up") {
    const reached = Boolean(a.arrived_customer_at) || remembered === "customer" || (local?.key === `${a.id}:customer` && local.reached === "customer");
    return reached ? "otp" : "to_customer";
  }
  return "collect";
}

/** A fix older than this is not used as the start of a route or a distance: it is a last known place, not where the rider is. */
const ROUTE_FIX_MAX_MS = 120_000;
type Point = { lat: number; lng: number };
const point = (lat: unknown, lng: unknown): Point | null => {
  const la = Number(lat), ln = Number(lng);
  return lat != null && lng != null && Number.isFinite(la) && Number.isFinite(ln) ? { lat: la, lng: ln } : null;
};
/** "350 m" under a kilometre, "2.4 km" above. */
const distText = (km: number) => (km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : formatKm(km));

/**
 * The one delivery the rider is on, as a courier app shows it: the map first, edge to edge, and a sheet over
 * its lower edge with the step in plain words ("Step 2 of 3"), the next stop, Navigate / Maps app / Call, the
 * cash to collect and ONE large button for the step, which stays in reach above the tab bar. With two orders
 * on hand the order switch sits at the top of the sheet. "Can't complete this delivery?" stays last, quiet.
 */
export function ActiveDelivery({ assignment: a, onChanged, onCompleted, onReported, moreToCollect = false, demo, switcher, rideNotice }: { assignment: RiderAssignment; onChanged: () => void | Promise<unknown>; onCompleted: (c: CompletedDelivery) => void;
  /** This phone reported that the delivery can't be completed and the server recorded it: it is about to leave the list. */ onReported?: () => void;
  /** Another order on hand is still waiting to be collected: collecting this one does not start the ride by itself. */ moreToCollect?: boolean;
  demo?: ActiveDeliveryDemo; /** Two orders on hand: the control that picks which one this screen shows. */ switcher?: React.ReactNode;
  /** Shown above the map only while riding to the customer, where the map fills the screen and whatever the home lists under the delivery is below the fold (a new request). */ rideNotice?: React.ReactNode }) {
  const { t } = useT();
  const leg = a.status === "picked_up" ? "customer" : "store";
  const remembered = useRememberedReached(a.id);
  const [local, setLocal] = React.useState<{ key: string; reached: Reached } | null>(null);
  const [undone, setUndone] = React.useState<string | null>(null);
  const step = undone === `${a.id}:${leg}` && leg === "customer" ? "to_customer" : currentStep(a, remembered, local);
  const [verifying, setVerifying] = React.useState(Boolean(demo?.verifying));
  // Owner, 24 Dec 2026 ("like Blinkit / Zepto"): the tap that collects the order starts the ride. The next
  // step's screen opens the in-app navigation by itself, once; closing it, or any other way of arriving at
  // that step (a reload, "not at the customer yet"), leaves the rider on the step's own screen. Not while
  // another order on hand is still to be collected: the rider is not leaving the pickup point yet.
  const [rideAfterCollect, setRideAfterCollect] = React.useState(false);

  // "I am at the customer": the step moves on only once the server has recorded the arrival. A refusal or a
  // request that never got there leaves the rider on "Go to the customer", told why, with the button to tap again.
  const [reaching, setReaching] = React.useState(false);
  const reachingRef = React.useRef(false);
  const reached = async (where: Reached) => {
    if (reachingRef.current) return;
    const arrive = () => { writeReached(a.id, where); setUndone(null); setLocal({ key: `${a.id}:${leg}`, reached: where }); };
    if (demo) { arrive(); return; }
    reachingRef.current = true; setReaching(true);
    try {
      const r = await riderArrivedAction(a.id);
      if (r.ok) arrive();
      // The server's own reason (the delivery may have been cancelled or given to someone else), then a fresh read.
      else { toast.warning(t("step.arrivedNotSent"), r.error); void onChanged(); }
    } catch { toast.warning(t("step.arrivedNotSent"), t("step.arrivedNotSentBody")); }
    finally { reachingRef.current = false; setReaching(false); }
  };
  const notYet = () => { writeReached(a.id, null); setLocal(null); setUndone(`${a.id}:${leg}`); };

  return (
    <section className="-mx-4 -mt-2" aria-label={t("active.label")}>
      {/* Two orders on hand: the switch is one slim row above the map, never inside the sheet (it used to take a fifth of it). */}
      {switcher ? <div className="px-4 pb-2 pt-1">{switcher}</div> : null}
      {rideNotice && step === "to_customer" ? <div className="px-4 pb-2">{rideNotice}</div> : null}
      {/* Keyed by step: the map, its route and the open navigation belong to one leg and start clean on the next. */}
      <StepScreen key={step} a={a} step={step} demo={demo} verifying={verifying} setVerifying={setVerifying}
        onReached={reached} reaching={reaching} onNotYet={notYet} onChanged={onChanged} onReported={onReported} onCompleted={(c) => { writeReached(a.id, null); onCompleted(c); }}
        startRide={rideAfterCollect} moreToCollect={moreToCollect} onCollected={() => { if (!moreToCollect) setRideAfterCollect(true); }} onRideClosed={() => setRideAfterCollect(false)} />
    </section>
  );
}

type StepScreenProps = {
  a: RiderAssignment; step: Step; demo?: ActiveDeliveryDemo;
  verifying: boolean; setVerifying: (v: boolean) => void;
  onReached: (where: Reached) => void; /** The arrival is being recorded. */ reaching?: boolean; onNotYet: () => void; onChanged: () => void | Promise<unknown>; onReported?: () => void; onCompleted: (c: CompletedDelivery) => void;
  /** The order was collected a moment ago: "Go to the customer" opens the in-app navigation by itself. */ startRide?: boolean;
  /** Another order on hand is still to be collected. */ moreToCollect?: boolean;
  onCollected?: () => void; onRideClosed?: () => void;
};

/**
 * One step of the journey: the map, then the sheet. Every figure is real or absent:
 *   - the route and "km · min" come from Google's Routes answer for this phone's fix → the customer (the
 *     warehouse is never drawn here);
 *   - without a road route, the straight-line distance from a fix under two minutes old, labelled as such;
 *   - without either, nothing.
 * The customer's pin, name, phone and door address are on the assignment only once it is accepted
 * (`rider_assignments()`), so nothing here is shown that the rider may not see.
 */
function StepScreen({ a, step, demo, verifying, setVerifying, onReached, reaching = false, onNotYet, onChanged, onReported, onCompleted, startRide = false, moreToCollect = false, onCollected, onRideClosed }: StepScreenProps) {
  const { t, lang } = useT();
  const idx = STEPS.findIndex((s) => s.key === step);
  // Opens by itself only on the step that follows "I have collected the order", and only where Navigate would
  // open it too (a Maps key and a pin on the address): the render below checks both.
  const [navOpen, setNavOpen] = React.useState(startRide && step === "to_customer" && !demo);
  const fix = useRiderStore((s) => s.gps.fix);
  const now = useNow();
  const c = customerOf(a);
  const drop = c.point ? point(c.point.lat, c.point.lng) : null;
  const next = "customer" as const;
  const dest = drop;
  // `now` is 0 until the shared clock has ticked once; nothing is asked of Google before the fix's age is known.
  const rider = fix && now && now - fix.at < ROUTE_FIX_MAX_MS ? { lat: fix.lat, lng: fix.lng } : null;
  // Owner, 24 Dec 2026: the warehouse is never on this map. The map, the route and the distance are the rider
  // and the customer only; without a fresh fix there is no route (it used to fall back to warehouse → customer).
  const from = step === "otp" || !now ? null : rider;
  const asked = useRoadRoute(demo ? null : from, demo ? null : dest);
  const route = step === "otp" ? null : demo ? demo.route ?? null : asked;
  const straightKm = rider && dest && step !== "otp" ? haversineKm(rider.lat, rider.lng, dest.lat, dest.lng) : null;
  const trip = route ? { main: t("trip.road", { km: distText(route.km), min: route.minutes }), note: t("trip.roadNote") }
    : straightKm != null ? { main: t("trip.straight", { km: distText(straightKm) }), note: t("trip.straightNote") }
    : null;
  const openUrl = dest ? navigateUrl(dest.lat, dest.lng) : null;
  const tripLine = trip ? (
    <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[15px] font-extrabold text-ink">
      <Route className="h-4.5 w-4.5 shrink-0 text-brand-700" aria-hidden /><span className="tabular">{trip.main}</span>
      {trip.note ? <span className="text-[13px] font-semibold text-ink-3">{trip.note}</span> : null}
    </p>
  ) : null;
  // In-app navigation needs the Maps key. The preview draws the button as the live site has it, and opens nothing.
  const inApp = demo ? demo.map !== "nokey" : isMapsConfigured();
  const startNav = () => { if (demo) return; primeNavVoice(t("nav.started"), lang); setNavOpen(true); };
  const navShown = navOpen && Boolean(dest) && inApp;
  const itemsLine = a.order.item_count === 1 ? t("pickup.oneItemToCollect") : t("pickup.itemsToCollect", { n: a.order.item_count });

  const stepLine = (
    <div className="flex items-center gap-3">
      <span className="shrink-0 text-[12px] font-extrabold uppercase tracking-wide text-brand-700">{t("active.stepOf", { n: idx + 1, total: STEPS.length })}</span>
      <Journey current={idx} />
    </div>
  );
  const nav = navShown && dest ? <RiderNavigation onClose={() => { setNavOpen(false); onRideClosed?.(); }} dest={dest} destKind={next} destName={c.name} store={null} /> : null;
  const distance = trip ? [trip.main, trip.note].filter(Boolean).join(" · ") : null;

  // Riding to the customer: the map is the screen and the details are a sheet over its lower part.
  if (step === "to_customer") {
    return (
      <>
        <RideScreen a={a} demo={demo} stepLine={stepLine} trip={trip} route={route} drop={drop} paused={navShown} openUrl={openUrl} distance={distance}
          inApp={inApp} onNavigate={startNav} reaching={reaching} onReached={() => onReached("customer")} onChanged={onChanged} onReported={onReported} />
        {nav}
      </>
    );
  }

  return (
    <>
      <DeliveryMapPanel shop={null} customer={drop} shopName={a.pickup.name} next={next} route={route} size="short"
        paused={navShown} openUrl={openUrl} distance={distance} demo={demo?.map} />

      <div className="relative z-10 -mt-6 rounded-[28px] bg-card px-4 pb-2 pt-4 shadow-sheet">
        {/* The step in plain words. The bars beside "Step n of 3" are the same count, drawn. */}
        <header>
          {stepLine}
          <h2 className="mt-1.5 font-display text-[22px] font-extrabold leading-tight text-ink">{t(STEPS[idx].label)}</h2>
        </header>

        <div className="pt-3.5">
          {step === "collect" ? <Collect a={a} itemsLine={itemsLine} tripLine={tripLine} onChanged={onChanged} demo={Boolean(demo)} more={moreToCollect}
            onTap={() => { if (inApp && drop && !moreToCollect) unlockNavVoice(); }} onCollected={() => { if (inApp && drop) onCollected?.(); }} /> : null}
          {step === "otp" ? <DeliveryOtpStep a={a} verifying={verifying} setVerifying={setVerifying} onNotYet={onNotYet} onCompleted={onCompleted} onRecheck={onChanged} demo={demo}
            extra={!verifying ? <CantDeliver a={a} onReported={onReported} onChanged={onChanged} row /> : null} /> : null}
          {!verifying && step !== "otp" ? <CantDeliver a={a} onReported={onReported} onChanged={onChanged} /> : null}
        </div>
      </div>

      {nav}
    </>
  );
}

/**
 * "Go to the customer", map first (owner's brief, 26 Dec 2026). The map fills everything between the top bar
 * and the tab bar; `DeliverySheet` lies over its lower part at one of three heights:
 *   collapsed  who it is for, how far (only a real distance), Navigate + Call, "I have arrived"
 *   half       + the written address, the customer's note, the money
 *   full       + the order's facts, every item, and "Can't complete this delivery?"
 * Navigate, Call and the step's button are in the sheet's foot, so they are on screen at every height. The map
 * is told how much of it the sheet covers and keeps the rider, the customer's pin and the route above that.
 */
function RideScreen({ a, demo, stepLine, trip, route, drop, paused, openUrl, distance, inApp, onNavigate, reaching, onReached, onChanged, onReported }: {
  a: RiderAssignment; demo?: ActiveDeliveryDemo; stepLine: React.ReactNode; trip: { main: string; note: string } | null; route: React.ComponentProps<typeof DeliveryMapPanel>["route"];
  drop: Point | null; paused: boolean; openUrl: string | null; distance: string | null; inApp: boolean; onNavigate: () => void; reaching: boolean; onReached: () => void;
  onChanged: () => void | Promise<unknown>; onReported?: () => void;
}) {
  const { t } = useT();
  const c = customerOf(a);
  const box = React.useRef<HTMLDivElement>(null);
  const boxH = useFillHeight(box, 300);
  const [covered, setCovered] = React.useState(0);
  const lines = addressLines(a.order.address, (landmark) => t("addr.near", { landmark }));
  // Under the name while the sheet is small: the first thing that says where, never the city alone.
  const where = lines.length > 1 ? lines.slice(0, -1).join(", ") : "";
  const small = Boolean(boxH && boxH < 500);
  return (
    <div ref={box} className="relative overflow-hidden bg-surface-2" style={{ height: boxH ?? "70dvh" }}>
      <div className="absolute inset-0">
        <DeliveryMapPanel shop={null} customer={drop} shopName={a.pickup.name} next="customer" route={route} size="fill" padBottom={boxH ? Math.min(covered, Math.max(0, boxH - 150)) : 0}
          paused={paused} openUrl={openUrl} distance={distance} demo={demo?.map} />
      </div>
      {boxH ? (
        <DeliverySheet boxHeight={boxH} onVisible={setCovered} initial={boxH < 560 ? "collapsed" : "half"} label={t("sheet.label")} moreLabel={t("sheet.more")} lessLabel={t("sheet.less")}
          head={(
            <div className="px-4 pb-3 pt-2.5">
              <div className="pr-12">{stepLine}</div>
              {/* A short screen (a 320 x 568 phone) keeps the map: the label and the address line wait in the sheet's body. */}
              {small ? <p className="sr-only">{t("ride.deliverTo")}</p> : <p className="mt-2.5 text-[12px] font-bold uppercase tracking-wide text-ink-3">{t("ride.deliverTo")}</p>}
              <p className={cn("truncate font-display text-[20px] font-extrabold leading-snug text-ink", small && "mt-2")}>{c.name}</p>
              {where && !small ? <p className="truncate text-[14px] font-semibold text-ink-2">{where}</p> : null}
              {trip ? (
                <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-ink">
                  <span className="font-display text-[19px] font-extrabold tabular text-info">{trip.main}</span>
                  {trip.note ? <span className="text-[12px] font-semibold text-ink-3">{trip.note}</span> : null}
                </p>
              ) : null}
            </div>
          )}
          foot={(
            <>
              <div className="grid grid-cols-[1.4fr_1fr] gap-2.5">
                <NavigateButton inApp={inApp} dest={drop} openUrl={openUrl} onNavigate={onNavigate} />
                {c.phone ? <a href={`tel:${c.phone}`} aria-label={t("action.callCustomer")} className={cn(act, "bg-success-50 text-success active:opacity-90")}><Phone className="h-5 w-5" aria-hidden />{t("action.call")}</a>
                  : <span className={actOff}><PhoneOff className="h-5 w-5" aria-hidden />{t("action.noNumber")}</span>}
              </div>
              <Button size="lg" fullWidth loading={reaching} onClick={onReached} className="mt-2.5 h-14 rounded-2xl text-[18px] font-bold shadow-[0_10px_24px_-12px_var(--color-brand-600)]">
                {reaching ? t("collect.confirming") : <>{t("customer.reached")} <ChevronRight className="h-6 w-6" aria-hidden /></>}
              </Button>
            </>
          )}>
          <div className="rounded-[18px] bg-surface-2 px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-ink-3"><MapPin className="h-3.5 w-3.5" aria-hidden />{t("ride.address")}</p>
            <address className="mt-1 not-italic">
              {lines.length > 1 ? lines.map((line, i) => <span key={i} className="block break-words text-[16px] font-semibold leading-snug text-ink">{line}</span>)
                : <span className="block text-[15px] font-semibold leading-snug text-ink-2">{t(drop ? "addr.noDoor" : "addr.noDoorNoPin")}{lines[0] ? <span className="mt-1 block text-ink">{lines[0]}</span> : null}</span>}
            </address>
            {a.order.delivery_instructions ? <p className="mt-2.5 flex items-start gap-2 border-t border-line pt-2.5 text-[15px] text-ink"><MessageSquareText className="mt-0.5 h-4.5 w-4.5 shrink-0 text-ink-3" aria-hidden /><span className="min-w-0 break-words"><span className="block text-[13px] font-semibold text-ink-3">{t("addr.note")}</span>{a.order.delivery_instructions}</span></p> : null}
          </div>
          <CashLine a={a} />
          <Facts a={a} />
          <p className="mt-4 text-[13px] font-bold text-ink-3">{a.order.item_count === 1 ? t("ride.oneItem") : t("ride.items", { n: a.order.item_count })}</p>
          <ItemList a={a} />
          <CantDeliver a={a} onReported={onReported} onChanged={onChanged} />
        </DeliverySheet>
      ) : null}
    </div>
  );
}

const act = "flex h-[52px] min-w-0 items-center justify-center gap-2 rounded-2xl px-3 text-[16px] font-bold select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2";
const actOff = "flex h-[52px] min-w-0 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-2 px-2 text-center text-[13px] font-semibold leading-tight text-ink-3";

/**
 * One Navigate (it used to be two buttons, "Navigate" and "Maps app"). The button opens the turn-by-turn
 * inside this app; the arrow at its end offers the phone's own maps app instead. Without a Maps key the
 * button is the phone's maps app; a stop without coordinates says "No map pin" and offers no route to nowhere.
 */
function NavigateButton({ inApp, dest, openUrl, onNavigate }: { /** The in-app navigation can be opened (a Maps key is set). */ inApp: boolean; dest: Point | null; openUrl: string | null; onNavigate: () => void }) {
  const { t } = useT();
  const [choose, setChoose] = React.useState(false);
  if (!dest || !openUrl) return <span className={actOff}><MapPinOff className="h-5 w-5" aria-hidden />{t("action.noLocation")}</span>;
  const solid = "bg-brand-600 text-white active:bg-brand-700";
  if (!inApp) return <a href={openUrl} target="_blank" rel="noreferrer" className={cn(act, solid)}><Navigation className="h-5 w-5" aria-hidden />{t("action.navigate")}</a>;
  const row = "flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 border-line-2 px-3.5 py-2.5 text-left active:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-600";
  return (
    <>
      <div className={cn("flex h-[52px] min-w-0 overflow-hidden rounded-2xl shadow-[0_10px_24px_-14px_var(--color-brand-600)]", solid)}>
        <button type="button" onClick={onNavigate} className="flex min-w-0 flex-1 items-center justify-center gap-2 pl-3 text-[16px] font-bold select-none active:bg-brand-700 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white">
          <Navigation className="h-5 w-5 shrink-0" aria-hidden /><span className="truncate">{t("action.navigate")}</span>
        </button>
        <button type="button" onClick={() => setChoose(true)} aria-label={t("nav.choose")} aria-haspopup="dialog" className="flex w-11 shrink-0 items-center justify-center border-l border-white/30 active:bg-brand-700 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white">
          <ChevronDown className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <BottomSheet open={choose} onClose={() => setChoose(false)} title={t("nav.choose")}>
        <div className="space-y-2.5 pb-2">
          <button type="button" className={row} onClick={() => { setChoose(false); onNavigate(); }}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700" aria-hidden><Navigation className="h-5 w-5" /></span>
            <span className="min-w-0"><span className="block text-[16px] font-bold text-ink">{t("nav.inApp")}</span><span className="block text-[13px] text-ink-3">{t("nav.inAppHint")}</span></span>
          </button>
          <a href={openUrl} target="_blank" rel="noreferrer" className={row} onClick={() => setChoose(false)}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-ink-2" aria-hidden><ExternalLink className="h-5 w-5" /></span>
            <span className="min-w-0"><span className="block text-[16px] font-bold text-ink">{t("nav.phoneApp")}</span><span className="block text-[13px] text-ink-3">{t("nav.phoneAppHint")}</span></span>
          </a>
        </div>
      </BottomSheet>
    </>
  );
}

/** The order's lines: how many, what, which pack. The same rows on the collect step and in the ride sheet. */
function ItemList({ a }: { a: RiderAssignment }) {
  return (
    <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
      {a.items.map((it, i) => (
        <li key={`${it.name}-${i}`} className="flex items-center gap-3 px-3.5 py-3">
          <span className="flex h-9 min-w-11 items-center justify-center rounded-xl bg-card px-2 text-[16px] font-extrabold tabular text-ink shadow-sm">× {it.quantity}</span>
          <span className="min-w-0 flex-1"><span className="block break-words text-[16px] font-semibold leading-snug text-ink">{it.name}</span>{it.pack_label ? <span className="block text-[14px] text-ink-3">{it.pack_label}</span> : null}{lineOptionsText(it) ? <span className="block text-[14px] font-semibold text-saffron-700">{lineOptionsText(it)}</span> : null}</span>
        </li>
      ))}
    </ul>
  );
}

/** One bar per step: the steps done are solid orange, the one in hand lighter, the rest grey. The words are in the heading under them. */
function Journey({ current }: { current: number }) {
  const { t } = useT();
  return (
    <ol className="grid min-w-0 flex-1 grid-cols-3 gap-1.5" aria-label={t("active.stepOf", { n: current + 1, total: STEPS.length })}>
      {STEPS.map((s, i) => (
        <li key={s.key} className={cn("h-1.5 rounded-full", i < current ? "bg-brand-600" : i === current ? "bg-brand-400" : "bg-surface-2")}>
          <span className="sr-only">{t(s.label)}{i < current ? ` (${t("common.done")})` : i === current ? ` (${t("common.current")})` : ""}</span>
        </li>
      ))}
    </ol>
  );
}

/** The order's quiet facts, under the actions: its number, when it is promised (only when set) and what the rider earns. */
function Facts({ a }: { a: RiderAssignment }) {
  const { t } = useT();
  const chip = "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3";
  return (
    <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px] font-bold">
      <span className={cn(chip, "bg-surface-2 text-ink-2")}>{t("req.order", { number: a.order.order_number })}</span>
      {a.order.promised_at ? <span className={cn(chip, "bg-surface-2 text-ink-2")}><Clock className="h-3.5 w-3.5" aria-hidden />{t("active.promisedBy", { time: formatTime(a.order.promised_at) })}</span> : null}
      {Number(a.earning) > 0 ? <span className={cn(chip, "bg-success-50 text-success")}><IndianRupee className="h-3.5 w-3.5" aria-hidden />{t("req.youEarn", { amount: formatINR(a.earning) })}</span> : null}
    </p>
  );
}

const FAIL_REASONS: { value: FailedDeliveryReason; label: TKey; hint: TKey }[] = [
  { value: "customer_unreachable", label: "fail.unreachable", hint: "fail.unreachableHint" },
  { value: "address_problem", label: "fail.address", hint: "fail.addressHint" },
  { value: "customer_refused", label: "fail.refused", hint: "fail.refusedHint" },
  { value: "vehicle_breakdown", label: "fail.breakdown", hint: "fail.breakdownHint" },
  { value: "emergency", label: "fail.emergency", hint: "fail.emergencyHint" },
  { value: "other", label: "fail.other", hint: "fail.otherHint" },
];

/** Report a delivery that can't be completed: the order goes back for re-dispatch and admin decides (retry or cancel). */
function CantDeliver({ a, onReported, onChanged, row }: { a: RiderAssignment; /** The server recorded this phone's report. */ onReported?: () => void; /** Re-reads the deliveries on hand. */ onChanged: () => void | Promise<unknown>; /** Drawn as a row of the last step's help group instead of a text link. */ row?: boolean }) {
  const { t } = useT();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<FailedDeliveryReason | null>(null);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const inFlight = React.useRef(false);
  const [error, setError] = React.useState<string | null>(null);
  const noteNeeded = reason === "other";
  const valid = reason !== null && (!noteNeeded || note.trim().length >= 5);
  // Before the order is collected there is nothing to bring back: it is simply offered to another rider.
  const collected = a.status === "picked_up";
  const submit = async () => {
    if (!valid || inFlight.current || !reason) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const r = await reportFailedDeliveryAction(a.id, reason, note);
      if (!r.ok) {
        // The delivery is not this rider's to report any more (cancelled, given to someone else, already
        // reported or delivered): the sheet closes and the fresh read says what became of it.
        if ("moved_on" in r) setOpen(false); else setError(r.error);
        void onChanged();
        return;
      }
      setOpen(false);
      // Not collected yet: nothing to bring back, the order simply waits for another rider.
      if (r.data.released) toast.info(t("fail.releasedTitle"), t("fail.releasedBody", { order: a.order.order_number }));
      else toast.info(t("fail.reportedTitle"), t("fail.reportedBody", { order: a.order.order_number }));
      onReported?.();
      void onChanged();
    } catch { setError(t("common.noConnectionRetry")); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return (
    <>
      {row ? <HelpRow icon={PackageX} tone="danger" onClick={() => { setOpen(true); setError(null); }}>{t("fail.link")}</HelpRow> : (
        <button type="button" onClick={() => { setOpen(true); setError(null); }} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold text-ink-3 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-600">
          {t("fail.link")}
        </button>
      )}
      <BottomSheet open={open} onClose={() => (busy ? undefined : setOpen(false))} title={t("fail.title")} description={t(collected ? "fail.description" : "fail.descriptionNotCollected", { order: a.order.order_number })}
        footer={<Button fullWidth size="lg" variant="danger" className="h-14 rounded-2xl text-[17px]" loading={busy} disabled={!valid} onClick={submit}>{busy ? t("fail.reporting") : t(collected ? "fail.submit" : "fail.submitNotCollected")}</Button>}>
        <fieldset className="space-y-2">
          <legend className="sr-only">{t("fail.whatWentWrong")}</legend>
          {FAIL_REASONS.map((r) => (
            <label key={r.value} className={cn("flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 px-3.5 py-2.5", reason === r.value ? "border-brand-600 bg-brand-50" : "border-line-2")}>
              <input type="radio" name="fail-reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="h-5 w-5 shrink-0 accent-brand-600" />
              <span><span className="block text-[16px] font-semibold text-ink">{t(r.label)}</span><span className="block text-[13px] text-ink-3">{t(r.hint)}</span></span>
            </label>
          ))}
        </fieldset>
        <div className="mt-3"><Textarea label={noteNeeded ? t("fail.whatHappened") : t("fail.noteOptional")} required={noteNeeded} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-16" maxLength={300} placeholder={t("fail.notePlaceholder")} /></div>
        {collected && a.order.payment_method === "cod" ? <p className="mt-2 text-[14px] text-ink-2">{t("fail.codNote")}</p> : null}
        {error ? <Alert tone="danger" className="mt-3">{error}</Alert> : null}
      </BottomSheet>
    </>
  );
}

/** The step's one large button. It stays above the tab bar (and the phone's own bottom inset) while the sheet is on screen. */
function StepButton({ children, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <div className="sticky z-10 -mx-4 mt-4 border-t border-line bg-card px-4 py-2.5" style={{ bottom: "calc(var(--bottom-nav-h) + var(--safe-bottom))" }}>
      <Button size="lg" fullWidth className="h-14 rounded-2xl text-[18px] font-bold shadow-[0_10px_24px_-12px_var(--color-brand-600)]" {...props}>{children}</Button>
    </div>
  );
}

/** The money on every step that needs it: cash to collect, or the online payment as the server holds it (never "paid" on a guess). */
function CashLine({ a, later }: { a: RiderAssignment; /** While collecting the order: the money is taken from the customer, not here. */ later?: boolean }) {
  return <PaymentLine a={a} later={later} className="mt-3" />;
}

function Collect({ a, itemsLine, tripLine, onChanged, demo, more = false, onTap, onCollected }: { a: RiderAssignment; itemsLine: string; /** The road ahead (rider → customer), when Google answered. */ tripLine: React.ReactNode; onChanged: () => void; demo: boolean;
  /** Another order on hand is still to be collected: the rider is told so instead of "now go to the customer". */ more?: boolean;
  /** Inside the tap itself (an iPhone lets a page speak only after it spoke once inside a gesture). */ onTap?: () => void;
  /** The server recorded the pickup. */ onCollected?: () => void }) {
  const { t } = useT();
  const [busy, setBusy] = React.useState(false);
  const inFlight = React.useRef(false);
  const [error, setError] = React.useState<string | null>(null);
  const confirm = async () => {
    if (inFlight.current || demo) return;
    onTap?.();
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const r = await pickupAction(a.id);
      // Refused: the reason stays on screen and the delivery is read again (it may not be this rider's any more).
      if (!r.ok) { setError(r.error); onChanged(); return; }
      toast.success(t("collect.pickedUp"), more ? t("collect.moreToCollect") : t("collect.nowToCustomer"));
      onCollected?.();
      onChanged();
    } catch { setError(t("common.noConnectionRetry")); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return (
    <div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[15px] font-semibold text-ink-2"><span>{itemsLine}</span><span className="text-[14px] text-ink-3">{t("req.order", { number: a.order.order_number })}</span></p>
      <ItemList a={a} />
      <CashLine a={a} later />
      {tripLine}
      {error ? <Alert tone="danger" className="mt-3 rounded-2xl text-[15px]">{error}</Alert> : null}
      <StepButton loading={busy} onClick={confirm}>{busy ? t("collect.confirming") : more ? <><Check className="h-6 w-6" aria-hidden /> {t("collect.pickedUpAll")}</> : <>{t("collect.start")} <ChevronRight className="h-6 w-6" aria-hidden /></>}</StepButton>
      <PickupScan a={a} onChanged={onChanged} more={more} />
    </div>
  );
}

/** Shown after a successful code check until the rider taps "Back to home": a green tick, the earning, and the cash now in hand. */
export function DeliveryComplete({ completed, onDone }: { completed: CompletedDelivery; onDone: () => void }) {
  const { t } = useT();
  const { assignment: a } = completed;
  const cod = a.order.payment_method === "cod" && Number(a.cod_amount) > 0;
  return (
    <section className="overflow-hidden rounded-[24px] bg-card shadow-card motion-safe:animate-pop" role="status">
      <div className="bg-success-50 px-5 pb-6 pt-8 text-center">
        <span className="relative mx-auto flex h-20 w-20 items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-success motion-safe:animate-tick-ring" aria-hidden />
          <span className="relative flex h-20 w-20 items-center justify-center rounded-full bg-success text-white shadow-[0_12px_28px_-12px_var(--color-success)]"><Check className="h-10 w-10" strokeWidth={3} aria-hidden /></span>
        </span>
        <h2 className="mt-4 font-display text-[26px] font-extrabold leading-tight text-ink">{t("done.title")}</h2>
        <p className="mt-2 inline-flex rounded-full bg-card px-3 py-1 text-[14px] font-semibold text-ink-2 shadow-sm">{t("req.order", { number: a.order.order_number })}</p>
      </div>
      <div className="space-y-2.5 p-4">
        <div className="flex items-center gap-3 rounded-[20px] bg-success-50 p-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-card text-success shadow-sm" aria-hidden><IndianRupee className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-ink-2">{t("done.addedToEarnings")}</p>
            <p className="font-display text-[26px] font-extrabold leading-tight tabular text-success">{formatINR(a.earning)}</p>
            <p className="text-[13px] leading-snug text-ink-2">{t("done.payoutPending")}</p>
          </div>
        </div>
        {cod ? (
          <div className="flex items-center gap-3 rounded-[20px] bg-saffron-50 p-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-card text-saffron-700 shadow-sm" aria-hidden><Banknote className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink-2">{t("done.cashLabel")}</p>
              <p className="font-display text-[22px] font-extrabold leading-tight tabular text-saffron-700">{formatINR(a.cod_amount)}</p>
              <p className="text-[13px] font-semibold leading-snug text-ink-2">{t("done.cashKeep")}</p>
            </div>
          </div>
        ) : null}
        <Button size="lg" fullWidth className="mt-1.5 h-14 rounded-2xl text-[18px] font-bold" onClick={onDone}>{t("done.backHome")}</Button>
      </div>
    </section>
  );
}
