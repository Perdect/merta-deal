"use client";
import * as React from "react";
import dynamic from "next/dynamic";
import { lineOptionsText } from "@/lib/cake";
import { Check, Phone, Navigation, Store as StoreIcon, Home, Banknote, MessageSquareText, ChevronRight, Map as MapIcon, Clock, IndianRupee } from "lucide-react";
import type { RiderAssignment } from "@/types/app";
import { pickupAction, reportFailedDeliveryAction, riderArrivedAction, type FailedDeliveryReason } from "@/lib/actions/rider";
import { DeliveryOtpStep, type ActiveDeliveryDemo, type CompletedDelivery } from "./delivery-otp-step";
import { PickupScan } from "./pickup-scan";
import { BottomSheet } from "@/components/ui/overlay";
import { Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/states";
import { toast } from "@/components/ui/toast";
import { cn, formatINR, formatTime } from "@/lib/utils";
import { useRiderStore, fixToTrackingLocation } from "./rider-store";
import { addressLines, customerOf, navigateUrl } from "./rider-utils";
import { useT, type TKey } from "@/lib/rider-i18n";
import { isMapsConfigured } from "@/lib/env";
import { primeNavVoice } from "./nav-voice";

/* The Google Maps library is fetched only with an active delivery; the waiting home chunk stays small. */
const RiderNavigation = dynamic(() => import("./rider-navigation").then((m) => m.RiderNavigation), { ssr: false });
const LiveMap = dynamic(() => import("@/components/shop/live-map").then((m) => m.LiveMap), { ssr: false, loading: () => <div className="mt-2 h-64 animate-pulse rounded-2xl bg-surface-2" aria-busy /> });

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

/**
 * The one delivery the rider is on: which step it is ("Step 2 of 4") in plain words, what to do, and one
 * large button for the next step. Navigate and Call are the two secondary buttons; "Can't complete this
 * delivery?" stays at the bottom, quiet.
 */
export function ActiveDelivery({ assignment: a, onChanged, onCompleted, demo }: { assignment: RiderAssignment; onChanged: () => void; onCompleted: (c: CompletedDelivery) => void; demo?: ActiveDeliveryDemo }) {
  const { t } = useT();
  const leg = a.status === "picked_up" ? "customer" : "store";
  const remembered = useRememberedReached(a.id);
  const [local, setLocal] = React.useState<{ key: string; reached: Reached } | null>(null);
  const [undone, setUndone] = React.useState<string | null>(null);
  const step = undone === `${a.id}:${leg}` ? (leg === "store" ? "to_pickup" : "to_customer") : currentStep(a, remembered, local);
  const idx = STEPS.findIndex((s) => s.key === step);
  const [verifying, setVerifying] = React.useState(Boolean(demo?.verifying));

  const reached = async (where: Reached) => {
    writeReached(a.id, where); setUndone(null); setLocal({ key: `${a.id}:${leg}`, reached: where });
    if (demo) return;
    const r = await riderArrivedAction(a.id, where);
    if (!r.ok) toast.warning(t("step.arrivedNotSent"), t("step.arrivedNotSentBody"));
  };
  const notYet = () => { writeReached(a.id, null); setLocal(null); setUndone(`${a.id}:${leg}`); };

  return (
    <section className="overflow-hidden rounded-[24px] bg-card shadow-card" aria-label={t("active.label")}>
      <header className="px-4 pt-4">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand-600 px-3 py-1.5 text-[13px] font-bold leading-none text-white"><span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden />{t("active.stepOf", { n: idx + 1, total: STEPS.length })}</span>
          {/* The OTP step names the order in its own header block. */}
          {step !== "otp" ? <span className="min-w-0 truncate text-[14px] font-semibold text-ink-3">{t("req.order", { number: a.order.order_number })}</span> : null}
        </div>
        <h2 className="mt-3 font-display text-[24px] font-extrabold leading-tight text-ink">{t(STEPS[idx].label)}</h2>
        <Journey current={idx} />
        {a.order.promised_at || Number(a.earning) > 0 ? (
          <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px] font-bold">
            {a.order.promised_at ? <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-ink-2"><Clock className="h-3.5 w-3.5" aria-hidden />{t("active.promisedBy", { time: formatTime(a.order.promised_at) })}</span> : null}
            {Number(a.earning) > 0 ? <span className="inline-flex min-h-8 items-center gap-1 rounded-full bg-success-50 px-3 text-success"><IndianRupee className="h-3.5 w-3.5" aria-hidden />{t("req.youEarn", { amount: formatINR(a.earning) })}</span> : null}
          </p>
        ) : null}
      </header>
      <div className="px-4 pb-4 pt-4">
        {step === "to_pickup" ? <GoToPickup a={a} onReached={() => reached("pickup")} /> : null}
        {step === "collect" ? <Collect a={a} onNotYet={notYet} onChanged={onChanged} demo={Boolean(demo)} /> : null}
        {step === "to_customer" ? <GoToCustomer a={a} onReached={() => reached("customer")} /> : null}
        {step === "otp" ? <DeliveryOtpStep a={a} verifying={verifying} setVerifying={setVerifying} onNotYet={notYet} onCompleted={(c) => { writeReached(a.id, null); onCompleted(c); }} demo={demo} /> : null}
        {!verifying ? <CantDeliver a={a} onReported={onChanged} /> : null}
      </div>
    </section>
  );
}

/** Four bars: the steps done are solid orange, the one in hand lighter, the rest grey. The words are in the heading above. */
function Journey({ current }: { current: number }) {
  const { t } = useT();
  return (
    <ol className="mt-3 grid grid-cols-4 gap-1.5" aria-label={t("active.stepOf", { n: current + 1, total: STEPS.length })}>
      {STEPS.map((s, i) => (
        <li key={s.key} className={cn("h-1.5 rounded-full", i < current ? "bg-brand-600" : i === current ? "bg-brand-400" : "bg-surface-2")}>
          <span className="sr-only">{t(s.label)}{i < current ? ` (${t("common.done")})` : i === current ? ` (${t("common.current")})` : ""}</span>
        </li>
      ))}
    </ol>
  );
}

const FAIL_REASONS: { value: FailedDeliveryReason; label: TKey; hint: TKey }[] = [
  { value: "customer_unreachable", label: "fail.unreachable", hint: "fail.unreachableHint" },
  { value: "address_problem", label: "fail.address", hint: "fail.addressHint" },
  { value: "customer_refused", label: "fail.refused", hint: "fail.refusedHint" },
  { value: "other", label: "fail.other", hint: "fail.otherHint" },
];

/** Report a handover that can't happen: the order goes back for re-dispatch and admin decides (retry or cancel). */
function CantDeliver({ a, onReported }: { a: RiderAssignment; onReported: () => void }) {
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
      <button type="button" onClick={() => { setOpen(true); setError(null); }} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold text-ink-3 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-600">
        {t("fail.link")}
      </button>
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

/**
 * The trip map, open from the start (owner, 26 Nov 2026): the shop, the customer's pin (an accepted delivery
 * carries the exact address) and this phone's own fix, with Google's road route to the stop that is next —
 * the shop until the bag is collected, then the customer. Hide folds it away for the rest of this delivery.
 */
function DeliveryMap({ a, leg }: { a: RiderAssignment; leg: "store" | "customer" }) {
  const { t } = useT();
  const [open, setOpen] = React.useState(true);
  const fix = useRiderStore((s) => s.gps.fix);
  const customer = customerOf(a);
  return (
    <div className="mt-2">
      {open ? <LiveMap store={{ lat: a.pickup_lat ?? a.pickup.lat, lng: a.pickup_lng ?? a.pickup.lng, name: a.pickup.name }} customer={customer.point} rider={fixToTrackingLocation(fix)} trail={[]} showRoute routeTo={leg} className="mt-2 rounded-2xl" /> : null}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-ink-3 active:bg-surface-2">
        <MapIcon className="h-5 w-5" aria-hidden />{open ? t("map.hide") : t("map.show")}
      </button>
    </div>
  );
}

const secondaryBtn = "inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-surface-2 px-3 text-[16px] font-bold text-ink select-none active:bg-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600";
const secondaryOff = "inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-2 px-3 text-[15px] font-semibold text-ink-3";

/**
 * Navigate + Call, side by side. Navigate opens the in-app navigation (owner, 27 Nov 2026: not the phone's
 * own map app); only without a Maps key does it fall back to the Google Maps directions link. Call is tel:.
 */
function ActionRow({ phone, dest, phoneTitle, nav, open, setOpen }: { phone: string | null; dest: { lat: number; lng: number } | null; /** Who the call goes to, for a screen reader; the button itself says "Call". */ phoneTitle: string; nav: { kind: "store" | "customer"; name: string; store: { lat: number; lng: number } | null };
  /** Navigation open: the step hides its own small map meanwhile (one Google map at a time). */ open: boolean; setOpen: (v: boolean) => void }) {
  const { t, lang } = useT();
  const icon = <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-white" aria-hidden><Navigation className="h-4 w-4" /></span>;
  return (
    <div className="mt-4 grid grid-cols-2 gap-2.5">
      {!dest ? <span className={secondaryOff}><Navigation className="h-5 w-5" aria-hidden /> {t("action.noLocation")}</span>
        : isMapsConfigured() ? <button type="button" onClick={() => { primeNavVoice(t("nav.started"), lang); setOpen(true); }} className={secondaryBtn}>{icon} {t("action.navigate")}</button>
        : <a href={navigateUrl(dest.lat, dest.lng)} target="_blank" rel="noreferrer" className={secondaryBtn}>{icon} {t("action.navigate")}</a>}
      {phone ? <a href={`tel:${phone}`} aria-label={phoneTitle} className={secondaryBtn}><span className="flex h-8 w-8 items-center justify-center rounded-full bg-success text-white" aria-hidden><Phone className="h-4 w-4" /></span> {t("action.call")}</a> : <span className={secondaryOff}><Phone className="h-5 w-5" aria-hidden /> {t("action.noNumber")}</span>}
      {open && dest ? <RiderNavigation onClose={() => setOpen(false)} dest={dest} destKind={nav.kind} destName={nav.name} store={nav.store} /> : null}
    </div>
  );
}

/** A place written large: who or what it is, then each part of the address on its own line. */
function Place({ icon, tone, label, title, lines, children }: { icon: React.ReactNode; /** Pickup is green, the drop orange: the same as the request card's route. */ tone: "pickup" | "drop"; label: string; title: string; lines: string[]; children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-[20px] bg-surface-2 p-3.5">
      <span className={cn("mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-card shadow-sm", tone === "pickup" ? "text-success" : "text-brand-700")} aria-hidden>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-bold uppercase tracking-wide text-ink-3">{label}</p>
        <p className="break-words font-display text-[20px] font-extrabold leading-snug text-ink">{title}</p>
        <address className="mt-0.5 not-italic">
          {lines.map((line, i) => <span key={i} className="block break-words text-[17px] font-semibold leading-snug text-ink-2">{line}</span>)}
        </address>
        {children}
      </div>
    </div>
  );
}

/** Cash to collect in amber, or "already paid" in green: the same line on every step that needs it. */
function CashLine({ a, later }: { a: RiderAssignment; /** At the shop: the money is taken from the customer, not here. */ later?: boolean }) {
  const { t } = useT();
  const cod = a.order.payment_method === "cod" && Number(a.cod_amount) > 0;
  return (
    <p className={cn("mt-4 flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-[17px] font-bold", cod ? "bg-saffron-50 text-saffron-700" : "bg-success-50 text-success")}>
      <Banknote className="h-6 w-6 shrink-0" aria-hidden />
      <span>{cod ? t(later ? "collect.cashLater" : "req.collectCash", { amount: formatINR(a.cod_amount) }) : t("req.prepaid")}</span>
    </p>
  );
}

const nextBtn = "mt-4 h-16 rounded-2xl text-[18px] font-bold shadow-[0_10px_24px_-12px_var(--color-brand-600)]";
const backLink = "mt-2 flex min-h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold text-ink-3 underline underline-offset-4 disabled:opacity-50";

function GoToPickup({ a, onReached }: { a: RiderAssignment; onReached: () => void }) {
  const { t } = useT();
  const [navOpen, setNavOpen] = React.useState(false);
  const lines = [[a.pickup.address_line1, a.pickup.area].filter(Boolean).join(", ")].filter(Boolean);
  return (
    <div>
      <Place icon={<StoreIcon className="h-6 w-6" />} tone="pickup" label={t("addr.shop")} title={a.pickup.name} lines={lines}>
        <p className="mt-1 text-[15px] text-ink-3">{a.order.item_count === 1 ? t("pickup.oneItemToCollect") : t("pickup.itemsToCollect", { n: a.order.item_count })}</p>
      </Place>
      <ActionRow phone={a.pickup.phone} dest={{ lat: a.pickup_lat ?? a.pickup.lat, lng: a.pickup_lng ?? a.pickup.lng }} phoneTitle={t("action.callShop")} nav={{ kind: "store", name: a.pickup.name, store: null }} open={navOpen} setOpen={setNavOpen} />
      {navOpen ? null : <DeliveryMap a={a} leg="store" />}
      <Button size="lg" fullWidth className={nextBtn} onClick={onReached}>{t("pickup.reached")} <ChevronRight className="h-6 w-6" aria-hidden /></Button>
    </div>
  );
}

function Collect({ a, onNotYet, onChanged, demo }: { a: RiderAssignment; onNotYet: () => void; onChanged: () => void; demo: boolean }) {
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
      <p className="text-[15px] font-semibold text-ink-2">{a.order.item_count === 1 ? t("pickup.oneItemToCollect") : t("pickup.itemsToCollect", { n: a.order.item_count })}</p>
      <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
        {a.items.map((it, i) => (
          <li key={`${it.name}-${i}`} className="flex items-center gap-3 px-3.5 py-3">
            <span className="flex h-9 min-w-11 items-center justify-center rounded-xl bg-card px-2 text-[16px] font-extrabold tabular text-ink shadow-sm">× {it.quantity}</span>
            <span className="min-w-0 flex-1"><span className="block break-words text-[16px] font-semibold leading-snug text-ink">{it.name}</span>{it.pack_label ? <span className="block text-[14px] text-ink-3">{it.pack_label}</span> : null}{lineOptionsText(it) ? <span className="block text-[14px] font-semibold text-saffron-700">{lineOptionsText(it)}</span> : null}</span>
          </li>
        ))}
      </ul>
      <CashLine a={a} later />
      {error ? <Alert tone="danger" className="mt-3 rounded-2xl text-[15px]">{error}</Alert> : null}
      <Button size="lg" fullWidth className={nextBtn} loading={busy} onClick={confirm}>{busy ? t("collect.confirming") : <><Check className="h-6 w-6" aria-hidden /> {t("collect.pickedUpAll")}</>}</Button>
      <PickupScan a={a} onChanged={onChanged} />
      <button type="button" onClick={onNotYet} className={backLink}>{t("step.notAtShop")}</button>
    </div>
  );
}

function GoToCustomer({ a, onReached }: { a: RiderAssignment; onReached: () => void }) {
  const { t } = useT();
  const [navOpen, setNavOpen] = React.useState(false);
  const c = customerOf(a);
  const lines = addressLines(a.order.address, (landmark) => t("addr.near", { landmark }));
  return (
    <div>
      <Place icon={<Home className="h-6 w-6" />} tone="drop" label={t("req.deliverTo")} title={c.name} lines={lines.length ? lines : [t("customer.noAddress")]}>
        {a.order.delivery_instructions ? <p className="mt-2 flex items-start gap-2 rounded-xl bg-card px-3 py-2.5 text-[15px] text-ink"><MessageSquareText className="mt-0.5 h-4.5 w-4.5 shrink-0 text-ink-3" aria-hidden /><span className="min-w-0 break-words"><span className="block text-[13px] font-semibold text-ink-3">{t("addr.note")}</span>{a.order.delivery_instructions}</span></p> : null}
      </Place>
      <CashLine a={a} />
      <ActionRow phone={c.phone} dest={c.point} phoneTitle={t("action.callCustomer")} nav={{ kind: "customer", name: c.name, store: { lat: a.pickup_lat ?? a.pickup.lat, lng: a.pickup_lng ?? a.pickup.lng } }} open={navOpen} setOpen={setNavOpen} />
      {navOpen ? null : <DeliveryMap a={a} leg="customer" />}
      <Button size="lg" fullWidth className={nextBtn} onClick={onReached}>{t("customer.reached")} <ChevronRight className="h-6 w-6" aria-hidden /></Button>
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
