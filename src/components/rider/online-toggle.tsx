"use client";
import * as React from "react";
import { Hourglass, Lock, Power } from "lucide-react";
import { setOfflineAfterAction, setOnlineAction } from "@/lib/actions/rider";
import { BottomSheet } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { useRiderStore } from "./rider-store";
import { getCurrentFix, GpsError } from "./use-rider-gps";
import { useT, type TKey } from "@/lib/rider-i18n";
import { EN } from "@/lib/rider-i18n-dict";
import { ensureLocationConsent, locationDeclinedLine, locationDeclinedTitle } from "./permission-disclosure";

const GPS_ERROR_KEY: Record<GpsError["code"], TKey> = { unsupported: "gpsError.unsupported", denied: "gpsError.denied", timeout: "gpsError.timeout", unavailable: "gpsError.unavailable" };

/**
 * Going online needs a real GPS fix first (`rider_set_online(true, lat, lng)`); if the phone refuses
 * location the rider is told why, in their language, and stays offline. Nothing is faked. Shared by the
 * header switch and the home screen's big button: the busy flag and the last failure live in the store,
 * so the two never send at once and the reason stays on screen after the toast has gone.
 *
 * Before the phone is asked for its location the first time, the rider reads the location disclosure and
 * agrees (`ensureLocationConsent`, permission-disclosure.tsx). "Not now" leaves the rider offline with one line
 * saying location is needed; a phone that has agreed, or that already allows location, is not asked again.
 */
export function useOnlineToggle() {
  const { t, lang } = useT();
  const rider = useRiderStore((s) => s.rider);
  const isOnline = useRiderStore((s) => s.isOnline);
  const activeDelivery = useRiderStore((s) => s.activeDelivery);
  const setOnline = useRiderStore((s) => s.setOnline);
  const setGps = useRiderStore((s) => s.setGps);
  const busy = useRiderStore((s) => s.onlineBusy);
  const errorKey = useRiderStore((s) => s.onlineError);
  const setBusy = useRiderStore((s) => s.setOnlineBusy);
  const offlineAfter = useRiderStore((s) => s.offlineAfter);
  const setOfflineAfter = useRiderStore((s) => s.setOfflineAfter);
  const status = rider?.status ?? "pending";
  const enabled = status === "active" && !busy;
  // 0078: with a delivery in hand the switch cannot be turned off. The database refuses it too; this only
  // saves the rider the round trip and explains why.
  const locked = isOnline && activeDelivery;

  const toggle = async () => {
    if (!enabled || useRiderStore.getState().onlineBusy) return;
    if (!isOnline) {
      // The disclosure comes before any location request, so before the phone's own permission prompt.
      if (!(await ensureLocationConsent({ lang }))) {
        const line = locationDeclinedLine(lang);
        setBusy(false, line);
        toast.info(locationDeclinedTitle(lang), line);
        return;
      }
      // The sheet was open in between: another tap (the header switch and the home button share this) may have started.
      if (useRiderStore.getState().onlineBusy) return;
    }
    setBusy(true, null);
    let failure: string | null = null;
    try {
      if (!isOnline) {
        const fix = await getCurrentFix();
        const r = await setOnlineAction(true, { lat: fix.lat, lng: fix.lng });
        if (!r.ok) { failure = r.error; toast.error(t("online.updateFailed"), r.error); return; }
        setGps({ fix, status: "starting", error: null });
        setOnline(true);
        toast.success(t("online.nowOnline"), t("online.nowOnlineBody"));
      } else {
        const r = await setOnlineAction(false);
        if (!r.ok) {
          // The server knows of a delivery this screen had not heard of yet: show it and say why.
          if ("code" in r && r.code === "ACTIVE_DELIVERIES") { const st = useRiderStore.getState(); st.setActiveDelivery(true); st.bumpAssignments(); toast.error(t("offline.lockTitle"), t("offline.lockBody")); return; }
          toast.error(t("online.updateFailed"), r.error); return;
        }
        setOnline(false);
        toast.info(t("online.nowOffline"), activeDelivery ? t("online.nowOfflineActive") : t("online.nowOfflineBody"));
      }
    } catch (e) {
      // A refused or missing GPS fix is named; anything else is a request that did not get through.
      failure = e instanceof GpsError ? GPS_ERROR_KEY[e.code] : "common.noConnectionRetry";
      toast.error(t("online.updateFailed"), t(failure as TKey));
    } finally {
      setBusy(false, failure);
    }
  };
  /** "Go offline after current deliveries" on or off. The store changes only on the server's answer. */
  const setAfter = async (on: boolean): Promise<boolean> => {
    if (useRiderStore.getState().onlineBusy) return false;
    setBusy(true);
    try {
      const r = await setOfflineAfterAction(on);
      if (!r.ok) { toast.error(t("online.updateFailed"), r.error); return false; }
      if (!r.data.supported) { toast.info(t("offline.lockTitle"), t("offline.notReady")); return false; }
      setOfflineAfter(r.data.offline_after);
      if (!r.data.is_online) { setOnline(false); toast.info(t("online.nowOffline"), t("online.nowOfflineBody")); return true; }
      toast.info(t(r.data.offline_after ? "offline.afterOn" : "offline.afterOff"));
      return true;
    } catch {
      toast.error(t("online.updateFailed"), t("common.noConnectionRetry"));
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** The reason the last attempt to go online failed, already worded (a dictionary line, or the server's own message). */
  const error = errorKey ? (errorKey in EN ? t(errorKey as TKey) : errorKey) : null;
  return { isOnline, busy, enabled, status, toggle, error, locked, offlineAfter, setAfter };
}

/** The app bar's online switch: a compact white pill with a dot, the word and a toggle; 44 px tall, green when online. */
export function OnlineSwitch({ className }: { className?: string }) {
  const { t } = useT();
  const { isOnline, busy, enabled, toggle, locked, offlineAfter, setAfter } = useOnlineToggle();
  const [sheet, setSheet] = React.useState(false);
  const finishing = locked && offlineAfter;
  return (
    <>
    <button type="button" role="switch" aria-checked={isOnline} aria-busy={busy} disabled={!enabled} aria-disabled={locked || undefined} onClick={locked ? () => setSheet(true) : toggle}
      aria-label={finishing ? t("offline.finishing") : locked ? `${t("online.youAreOnline")}. ${t("offline.lockTitle")}` : isOnline ? t("online.youAreOnline") : t("online.youAreOffline")}
      className={cn("inline-flex h-11 shrink-0 items-center rounded-full bg-card px-1.5 shadow-card transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-60",
        className)}>
      {/* No word or dot here (owner, 24 Dec 2026): the dot on the rider's photo beside the name says online / offline; this is only the switch. */}
      <span aria-hidden className={cn("relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 motion-reduce:transition-none", finishing ? "bg-warning" : isOnline ? "bg-success" : "bg-line-2")}>
        <span className={cn("inline-flex h-5 w-5 items-center justify-center rounded-full bg-white shadow transition-transform duration-200 motion-reduce:transition-none", isOnline ? "translate-x-6" : "translate-x-1", busy && "motion-safe:animate-pulse-soft")}>
          {/* On a delivery the switch is held on: the lock says so before the tap does. */}
          {finishing ? <Hourglass className="h-3 w-3 text-warning" /> : locked ? <Lock className="h-3 w-3 text-success" /> : null}
        </span>
      </span>
    </button>
    <BottomSheet open={sheet && locked} onClose={() => (busy ? undefined : setSheet(false))} title={t(finishing ? "offline.finishing" : "offline.lockTitle")} description={t(finishing ? "offline.finishingBody" : "offline.lockBody")}>
      <div className="space-y-3 pb-1">
        {finishing ? (
          <Button fullWidth size="lg" className="h-14 rounded-2xl text-[17px]" loading={busy} onClick={async () => { if (await setAfter(false)) setSheet(false); }}>{t("offline.cancel")}</Button>
        ) : (
          <>
            <Button fullWidth size="lg" className="h-14 rounded-2xl text-[17px]" loading={busy} onClick={async () => { if (await setAfter(true)) setSheet(false); }}><Hourglass className="h-5 w-5" aria-hidden /> {t("offline.after")}</Button>
            <p className="px-1 text-[14px] font-medium leading-snug text-ink-3">{t("offline.afterHint")}</p>
          </>
        )}
        <Button fullWidth size="lg" variant="secondary" className="h-13 rounded-2xl text-[16px]" disabled={busy} onClick={() => setSheet(false)}>{t(finishing ? "common.close" : "offline.keep")}</Button>
      </div>
    </BottomSheet>
    </>
  );
}

/** The home screen's one control while offline: a large button that asks for the location and goes online. */
export function GoOnlineButton({ className }: { className?: string }) {
  const { t } = useT();
  const { busy, enabled, toggle, error } = useOnlineToggle();
  return (
    <div className={className}>
      <Button size="lg" fullWidth className="h-14 rounded-2xl text-[18px] shadow-[0_10px_24px_-12px_var(--color-brand-600)]" loading={busy} disabled={!enabled} onClick={toggle}>
        {busy ? t("online.gettingLocation") : <><Power className="h-6 w-6" aria-hidden /> {t("home.goOnline")}</>}
      </Button>
      {error ? <p role="alert" className="mt-3 rounded-2xl bg-danger-50 px-3.5 py-3 text-left text-[15px] font-semibold text-danger">{error}</p> : null}
    </div>
  );
}
