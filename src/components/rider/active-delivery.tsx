"use client";
import * as React from "react";
import dynamic from "next/dynamic";
import { lineOptionsText } from "@/lib/cake";
import { Check, Phone, PhoneOff, Navigation, Store as StoreIcon, Home, Banknote, MessageSquareText, ChevronRight, Clock, IndianRupee, ExternalLink, MapPinOff, Route, PackageX } from "lucide-react";
import type { RiderAssignment } from "@/types/app";
import { pickupAction, reportFailedDeliveryAction, riderArrivedAction, type FailedDeliveryReason } from "@/lib/actions/rider";
import { PaymentLine } from "./payment-status";
import { HelpRow } from "./help-row";
import { DeliveryOtpStep, type ActiveDeliveryDemo, type CompletedDelivery } from "./delivery-otp-step";
import { PickupScan } from "./pickup-scan";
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
import { primeNavVoice } from "./nav-voice";

/* Google Maps is drawn in the browser only, and only with an active delivery. One Google map at a time: the
   step's map is put away while the full-screen navigation is open. */
const RiderNavigation = dynamic(() => import("./rider-navigation").then((m) => m.RiderNavigation), { ssr: false });
const DeliveryMapPanel = dynamic(() => import("./delivery-map").then((m) => m.DeliveryMapPanel), { ssr: false, loading: () => <div className="h-[26dvh] min-h-[176px] w-full animate-pulse bg-surface-2" aria-busy /> });

/**
 * Four steps mapped onto the backend:
 *   accepted  + not yet at the pickup point  → Go to pickup
 *   accepted  + arrived_pickup_at             → Collect the order   (rider_pickup / scan → picked_up)
 *   picked_up + not yet at the customer       → Go to customer
 *   picked_up + arrived_customer_at           → Complete with OTP   (verify_delivery_otp → delivered)
 * Reaching the customer is also when the delivery code goes to the customer by SMS (0059); this app is told
 * how that went and never the code. The OTP step itself is `DeliveryOtpStep` (./delivery-otp-step).
 * The assignment status is the database's. "Reached" is recorded by rider_mark_arrived and read back from
 * the assignment (0051); until that migration is live the tap is also remembered on this phone.
 */
type Step = "to_pickup" | "collect" | "to_customer" | "otp";
const STEPS: { key: Step; label: TKey }[] = [
  { key: "to_pickup", label: "step.toPickup" },
  { key: "collect", label: "step.collect" },
  { key: "to_customer", label: "step.toCustomer" },
  { key: "otp", label: "step.otp" },
];
type Reached = "pickup" | "customer";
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
  const reached = Boolean(a.arrived_pickup_at) || remembered === "pickup" || (local?.key === `${a.id}:store` && local.reached === "pickup");
  return reached ? "collect" : "to_pickup";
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
 * its lower edge with the step in plain words ("Step 2 of 4"), the next stop, Navigate / Maps app / Call, the
 * cash to collect and ONE large button for the step, which stays in reach above the tab bar. With two orders
 * on hand the order switch sits at the top of the sheet. "Can't complete this delivery?" stays last, quiet.
 */
export function ActiveDelivery({ assignment: a, onChanged, onCompleted, demo, switcher }: { assignment: RiderAssignment; onChanged: () => void | Promise<unknown>; onCompleted: (c: CompletedDelivery) => void; demo?: ActiveDeliveryDemo; /** Two orders on hand: the control that picks which one this screen shows. */ switcher?: React.ReactNode }) {
  const { t } = useT();
  const leg = a.status === "picked_up" ? "customer" : "store";
  const remembered = useRememberedReached(a.id);
  const [local, setLocal] = React.useState<{ key: string; reached: Reached } | null>(null);
  const [undone, setUndone] = React.useState<string | null>(null);
  const step = undone === `${a.id}:${leg}` ? (leg === "store" ? "to_pickup" : "to_customer") : currentStep(a, remembered, local);
  const [verifying, setVerifying] = React.useState(Boolean(demo?.verifying));

  const reached = async (where: Reached) => {
    writeReached(a.id, where); setUndone(null); setLocal({ key: `${a.id}:${leg}`, reached: where });
    if (demo) return;
    const r = await riderArrivedAction(a.id, where);
    if (!r.ok) toast.warning(t("step.arrivedNotSent"), t("step.arrivedNotSentBody"));
  };
  const notYet = () => { writeReached(a.id, null); setLocal(null); setUndone(`${a.id}:${leg}`); };

  return (
    <section className="-mx-4 -mt-2" aria-label={t("active.label")}>
      {/* Keyed by step: the map, its route and the open navigation belong to one leg and start clean on the next. */}
      <StepScreen key={step} a={a} step={step} switcher={switcher} demo={demo} verifying={verifying} setVerifying={setVerifying}
        onReached={reached} onNotYet={notYet} onChanged={onChanged} onCompleted={(c) => { writeReached(a.id, null); onCompleted(c); }} />
    </section>
  );
}

type StepScreenProps = {
  a: RiderAssignment; step: Step; switcher?: React.ReactNode; demo?: ActiveDeliveryDemo;
  verifying: boolean; setVerifying: (v: boolean) => void;
  onReached: (where: Reached) => void; onNotYet: () => void; onChanged: () => void | Promise<unknown>; onCompleted: (c: CompletedDelivery) => void;
};

/**
 * One step of the journey: the map for its leg, then the sheet. Every figure is real or absent:
 *   - the route and "km · min" come from Google's Routes answer for the leg (rider → warehouse, then rider →
 *     customer; warehouse → customer while the order is being collected, or when the phone has no fresh fix);
 *   - without a road route, the straight-line distance from a fix under two minutes old, labelled as such;
 *   - without either, nothing.
 * The customer's pin, name, phone and door address are on the assignment only once it is accepted
 * (`rider_assignments()`), so nothing here is shown that the rider may not see.
 */
function StepScreen({ a, step, switcher, demo, verifying, setVerifying, onReached, onNotYet, onChanged, onCompleted }: StepScreenProps) {
  const { t, lang } = useT();
  const idx = STEPS.findIndex((s) => s.key === step);
  const [navOpen, setNavOpen] = React.useState(false);
  const fix = useRiderStore((s) => s.gps.fix);
  const now = useNow();
  const c = customerOf(a);
  const shop = point(a.pickup_lat ?? a.pickup.lat, a.pickup_lng ?? a.pickup.lng);
  const drop = c.point ? point(c.point.lat, c.point.lng) : null;
  const next: "store" | "customer" = step === "to_pickup" ? "store" : "customer";
  const dest = next === "store" ? shop : drop;
  const riding = step === "to_pickup" || step === "to_customer";
  // `now` is 0 until the shared clock has ticked once; nothing is asked of Google before the fix's age is known.
  const rider = fix && now && now - fix.at < ROUTE_FIX_MAX_MS ? { lat: fix.lat, lng: fix.lng } : null;
  const fromShop = step === "collect" || (step === "to_customer" && !rider);
  const from = step === "otp" || !now ? null : fromShop ? shop : rider;
  const asked = useRoadRoute(demo ? null : from, demo ? null : dest);
  const route = step === "otp" ? null : demo ? demo.route ?? null : asked;
  const straightKm = rider && dest && step !== "otp" ? haversineKm(rider.lat, rider.lng, dest.lat, dest.lng) : null;
  const trip = route ? (fromShop ? { main: t("trip.nextRoad", { km: distText(route.km), min: route.minutes }), note: null } : { main: t("trip.road", { km: distText(route.km), min: route.minutes }), note: t("trip.roadNote") })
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
  const pickupLines = [[a.pickup.address_line1, a.pickup.area].filter(Boolean).join(", ")].filter(Boolean);
  const itemsLine = a.order.item_count === 1 ? t("pickup.oneItemToCollect") : t("pickup.itemsToCollect", { n: a.order.item_count });

  return (
    <>
      <DeliveryMapPanel shop={shop} customer={drop} shopName={a.pickup.name} next={next} route={route} routeMuted={step === "collect"} size={riding && !switcher ? "tall" : "short"}
        paused={navOpen} openUrl={openUrl} distance={trip ? [trip.main, trip.note].filter(Boolean).join(" · ") : null} demo={demo?.map} />

      <div className="relative z-10 -mt-6 rounded-[28px] bg-card px-4 pb-2 pt-4 shadow-sheet">
        {switcher ? <div className="mb-4">{switcher}</div> : null}
        {/* The step in plain words. The four bars beside "Step n of 4" are the same count, drawn. */}
        <header>
          <div className="flex items-center gap-3">
            <span className="shrink-0 text-[12px] font-extrabold uppercase tracking-wide text-brand-700">{t("active.stepOf", { n: idx + 1, total: STEPS.length })}</span>
            <Journey current={idx} />
          </div>
          <h2 className="mt-1.5 font-display text-[22px] font-extrabold leading-tight text-ink">{t(STEPS[idx].label)}</h2>
        </header>

        <div className="pt-3.5">
          {step === "to_pickup" ? (
            <>
              <Place icon={<StoreIcon className="h-6 w-6" />} tone="pickup" label={t("active.stopPickup")} title={a.pickup.name} trip={tripLine} lines={pickupLines}
                actions={<Actions inApp={inApp} dest={dest} openUrl={openUrl} phone={a.pickup.phone} phoneTitle={t("action.callShop")} onNavigate={startNav} />}>
                <p className="mt-1 text-[14px] font-semibold text-ink-3">{itemsLine}</p>
              </Place>
              <Facts a={a} />
              <StepButton onClick={() => onReached("pickup")}>{t("pickup.reached")} <ChevronRight className="h-6 w-6" aria-hidden /></StepButton>
            </>
          ) : null}
          {step === "collect" ? <Collect a={a} itemsLine={itemsLine} tripLine={tripLine} onNotYet={onNotYet} onChanged={onChanged} demo={Boolean(demo)} /> : null}
          {step === "to_customer" ? (
            <>
              <Place icon={<Home className="h-6 w-6" />} tone="drop" label={t("req.deliverTo")} title={c.name} trip={tripLine}
                lines={(() => { const lines = addressLines(a.order.address, (landmark) => t("addr.near", { landmark })); return lines.length ? lines : [t("customer.noAddress")]; })()}
                actions={<Actions inApp={inApp} dest={dest} openUrl={openUrl} phone={c.phone} phoneTitle={t("action.callCustomer")} onNavigate={startNav} />}>
                {a.order.delivery_instructions ? <p className="mt-2.5 flex items-start gap-2 border-t border-line pt-2.5 text-[15px] text-ink"><MessageSquareText className="mt-0.5 h-4.5 w-4.5 shrink-0 text-ink-3" aria-hidden /><span className="min-w-0 break-words"><span className="block text-[13px] font-semibold text-ink-3">{t("addr.note")}</span>{a.order.delivery_instructions}</span></p> : null}
              </Place>
              <CashLine a={a} />
              <Facts a={a} />
              <StepButton onClick={() => onReached("customer")}>{t("customer.reached")} <ChevronRight className="h-6 w-6" aria-hidden /></StepButton>
            </>
          ) : null}
          {step === "otp" ? <DeliveryOtpStep a={a} verifying={verifying} setVerifying={setVerifying} onNotYet={onNotYet} onCompleted={onCompleted} onRecheck={onChanged} demo={demo}
            extra={!verifying ? <CantDeliver a={a} onReported={onChanged} row /> : null} /> : null}
          {!verifying && step !== "otp" ? <CantDeliver a={a} onReported={onChanged} /> : null}
        </div>
      </div>

      {navOpen && dest ? <RiderNavigation onClose={() => setNavOpen(false)} dest={dest} destKind={next} destName={next === "store" ? a.pickup.name : c.name} store={next === "customer" ? shop : null} /> : null}
    </>
  );
}

/** Four bars: the steps done are solid orange, the one in hand lighter, the rest grey. The words are in the heading under them. */
function Journey({ current }: { current: number }) {
  const { t } = useT();
  return (
    <ol className="grid min-w-0 flex-1 grid-cols-4 gap-1.5" aria-label={t("active.stepOf", { n: current + 1, total: STEPS.length })}>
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
  { value: "other", label: "fail.other", hint: "fail.otherHint" },
];

/** Report a handover that can't happen: the order goes back for re-dispatch and admin decides (retry or cancel). */
function CantDeliver({ a, onReported, row }: { a: RiderAssignment; onReported: () => void; /** Drawn as a row of the last step's help group instead of a text link. */ row?: boolean }) {
  const { t } = useT();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<FailedDeliveryReason | null>(null);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const noteNeeded = reason === "other";
  const valid = reason !== null && (!noteNeeded || note.trim().length >= 5);
  const submit = async () => {
    if (!valid || busy || !reason) return;
    setBusy(true); setError(null);
    const r = await reportFailedDeliveryAction(a.id, reason, note);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setOpen(false);
    toast.info(t("fail.reportedTitle"), t("fail.reportedBody", { order: a.order.order_number }));
    onReported();
  };
  return (
    <>
      {row ? <HelpRow icon={PackageX} tone="danger" onClick={() => { setOpen(true); setError(null); }}>{t("fail.link")}</HelpRow> : (
        <button type="button" onClick={() => { setOpen(true); setError(null); }} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold text-ink-3 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-600">
          {t("fail.link")}
        </button>
      )}
      <BottomSheet open={open} onClose={() => (busy ? undefined : setOpen(false))} title={t("fail.title")} description={t("fail.description", { order: a.order.order_number })}
        footer={<Button fullWidth size="lg" variant="danger" className="h-14 rounded-2xl text-[17px]" loading={busy} disabled={!valid} onClick={submit}>{busy ? t("fail.reporting") : t("fail.submit")}</Button>}>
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
        {a.order.payment_method === "cod" ? <p className="mt-2 text-[14px] text-ink-2">{t("fail.codNote")}</p> : null}
        {error ? <Alert tone="danger" className="mt-3">{error}</Alert> : null}
      </BottomSheet>
    </>
  );
}

const tile = "flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-2 text-center text-[14px] font-bold leading-tight select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2";
const tileOff = "flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line-2 px-2 text-center text-[13px] font-semibold leading-tight text-ink-3";

/**
 * Three ways to act on the next stop, side by side, each 64 px tall:
 *   Navigate   the in-app turn-by-turn (owner, 27 Nov 2026), offered only with a Maps key;
 *   Maps app   the stop's real coordinates in the phone's own maps app (a plain Google Maps link);
 *   Call       the warehouse or the customer (tel:).
 * A stop without coordinates says "No map pin" instead of offering a route to nowhere.
 */
function Actions({ inApp: canNavigate, dest, openUrl, phone, phoneTitle, onNavigate }: { /** The in-app navigation can be opened (a Maps key is set). */ inApp: boolean; dest: Point | null; openUrl: string | null; phone: string | null; /** Who the call goes to, for a screen reader; the button itself says "Call". */ phoneTitle: string; onNavigate: () => void }) {
  const { t } = useT();
  const inApp = Boolean(dest) && canNavigate;
  return (
    <div className="mt-3 grid grid-cols-3 gap-2.5">
      {!dest || !openUrl ? <span className={cn(tileOff, "col-span-2")}><MapPinOff className="h-5 w-5" aria-hidden />{t("action.noLocation")}</span> : (
        <>
          {inApp ? <button type="button" onClick={onNavigate} className={cn(tile, "bg-brand-600 text-white shadow-[0_10px_24px_-14px_var(--color-brand-600)] active:bg-brand-700")}><Navigation className="h-5 w-5" aria-hidden />{t("action.navigate")}</button> : null}
          <a href={openUrl} target="_blank" rel="noreferrer" aria-label={t("map.openApp")} className={cn(tile, "bg-surface-2 text-ink active:bg-line", !inApp && "col-span-2")}><ExternalLink className="h-5 w-5 text-brand-700" aria-hidden />{inApp ? t("map.appShort") : t("map.openApp")}</a>
        </>
      )}
      {phone ? <a href={`tel:${phone}`} aria-label={phoneTitle} className={cn(tile, "bg-success-50 text-success active:opacity-90")}><Phone className="h-5 w-5" aria-hidden />{t("action.call")}</a>
        : <span className={tileOff}><PhoneOff className="h-5 w-5" aria-hidden />{t("action.noNumber")}</span>}
    </div>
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

/**
 * The next stop: who or what it is and how far (when that is really known), then the three actions, then the
 * address written large, each part on its own line. The actions come before the address so that Navigate and
 * Call are on screen without scrolling on a small phone.
 */
function Place({ icon, tone, label, title, trip, actions, lines, children }: { icon: React.ReactNode; /** Pickup is green, the drop orange: the same as the request card's route. */ tone: "pickup" | "drop"; label: string; title: string; trip: React.ReactNode; actions: React.ReactNode; lines: string[]; children?: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", tone === "pickup" ? "bg-success-50 text-success" : "bg-brand-50 text-brand-700")} aria-hidden>{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-bold uppercase tracking-wide text-ink-3">{label}</p>
          <p className="break-words font-display text-[19px] font-extrabold leading-snug text-ink">{title}</p>
        </div>
      </div>
      {trip}
      {actions}
      <div className="mt-3 rounded-[18px] bg-surface-2 px-3.5 py-3">
        <address className="not-italic">
          {lines.map((line, i) => <span key={i} className="block break-words text-[16px] font-semibold leading-snug text-ink">{line}</span>)}
        </address>
        {children}
      </div>
    </div>
  );
}

/** The money on every step that needs it: cash to collect, or the online payment as the server holds it (never "paid" on a guess). */
function CashLine({ a, later }: { a: RiderAssignment; /** At the shop: the money is taken from the customer, not here. */ later?: boolean }) {
  return <PaymentLine a={a} later={later} className="mt-3" />;
}

const backLink = "flex min-h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold text-ink-3 underline underline-offset-4 disabled:opacity-50";

function Collect({ a, itemsLine, tripLine, onNotYet, onChanged, demo }: { a: RiderAssignment; itemsLine: string; /** The road ahead (warehouse → customer), when Google answered. */ tripLine: React.ReactNode; onNotYet: () => void; onChanged: () => void; demo: boolean }) {
  const { t } = useT();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const confirm = async () => {
    if (busy || demo) return;
    setBusy(true); setError(null);
    try {
      const r = await pickupAction(a.id);
      if (!r.ok) { setError(r.error); return; }
      toast.success(t("collect.pickedUp"), t("collect.nowToCustomer"));
      onChanged();
    } catch { setError(t("common.noConnectionRetry")); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[15px] font-semibold text-ink-2"><span>{itemsLine}</span><span className="text-[14px] text-ink-3">{t("req.order", { number: a.order.order_number })}</span></p>
      <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
        {a.items.map((it, i) => (
          <li key={`${it.name}-${i}`} className="flex items-center gap-3 px-3.5 py-3">
            <span className="flex h-9 min-w-11 items-center justify-center rounded-xl bg-card px-2 text-[16px] font-extrabold tabular text-ink shadow-sm">× {it.quantity}</span>
            <span className="min-w-0 flex-1"><span className="block break-words text-[16px] font-semibold leading-snug text-ink">{it.name}</span>{it.pack_label ? <span className="block text-[14px] text-ink-3">{it.pack_label}</span> : null}{lineOptionsText(it) ? <span className="block text-[14px] font-semibold text-saffron-700">{lineOptionsText(it)}</span> : null}</span>
          </li>
        ))}
      </ul>
      <CashLine a={a} later />
      {tripLine}
      {error ? <Alert tone="danger" className="mt-3 rounded-2xl text-[15px]">{error}</Alert> : null}
      <StepButton loading={busy} onClick={confirm}>{busy ? t("collect.confirming") : <><Check className="h-6 w-6" aria-hidden /> {t("collect.pickedUpAll")}</>}</StepButton>
      <PickupScan a={a} onChanged={onChanged} />
      <button type="button" onClick={onNotYet} className={cn(backLink, "mt-1")}>{t("step.notAtShop")}</button>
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
