"use client";
import * as React from "react";
import { getRinger, type RingtoneKey, type SoundState } from "./ringtone";
import { useAlertPrefs, listenAlertPrefs } from "./prefs";

const LOCK = "md-alert-ringer";
const COURIER_LOCK = "md-alert-courier";

/**
 * What this page holds of the browser-wide locks. One copy per page, shared by every component that uses
 * the hook. The banner, the settings block and the alert popup are mounted side by side; while each ran
 * its own election on the same lock they took it from one another exactly like separate tabs (after a
 * tab switch the banner's copy held the ring, so the popup's copy stopped ringing and the settings block
 * said "Another tab" about its own tab).
 * `leader`: this tab holds the ring. `elsewhere`: another tab of this browser holds it, which a tab whose
 * sound still needs a tap can also see (it asks the lock manager; it never takes the lock itself).
 * `courier`: this tab is the one that asks the server to send pending pushes.
 */
type TabLocks = { leader: boolean; elsewhere: boolean; courier: boolean };
/** Until the locks answer, and in a browser without Web Locks (older ones): every tab rings and sends. */
const UNDECIDED: TabLocks = { leader: true, elsewhere: false, courier: true };
let tab = UNDECIDED;
const tabListeners = new Set<() => void>();
function setTab(patch: Partial<TabLocks>) {
  const next = { ...tab, ...patch };
  if (next.leader === tab.leader && next.elsewhere === tab.elsewhere && next.courier === tab.courier) return;
  tab = next;
  tabListeners.forEach((l) => l());
}
const subscribeTab = (fn: () => void) => { tabListeners.add(fn); return () => { tabListeners.delete(fn); }; };
const readTab = () => tab;
const readTabServer = () => UNDECIDED;

/** The components on this page that have an alert live right now. One is enough to ring. */
const wanting = new Set<string>();
/** Play only when an alert is live, sound is unlocked, the device is not muted and this tab holds the ring. */
function applyRing() {
  const ringer = getRinger();
  const { muted, ringtone } = useAlertPrefs.getState();
  if (wanting.size > 0 && !muted && tab.leader && ringer.state() === "ready") ringer.start(ringtone); else ringer.stop();
}

let users = 0;
let stopLocks: (() => void) | null = null;
let claimRing: (steal: boolean) => void = () => {};

/** Starts this page's share of the two locks; returns the function that gives them back. */
function startLocks(): () => void {
  if (typeof navigator === "undefined" || !("locks" in navigator)) return () => {};
  const ringer = getRinger();
  let stopped = false;

  // One tab per browser asks the server to send pending pushes. This has nothing to do with sound, so it
  // has its own lock: push must still go out when no tab here is able to ring.
  let courierRelease: (() => void) | null = null; let courierRetry: ReturnType<typeof setTimeout> | null = null;
  const courier = () => {
    if (stopped) return;
    void navigator.locks.request(COURIER_LOCK, { ifAvailable: true }, (lock) => {
      if (stopped) return Promise.resolve();
      if (!lock) { setTab({ courier: false }); courierRetry = setTimeout(courier, 4000); return Promise.resolve(); }
      setTab({ courier: true });
      return new Promise<void>((resolve) => { courierRelease = resolve; });
    });
  };
  courier();

  // Leader election across tabs. Only a tab whose sound is unlocked may lead (a silent leader would
  // mean nobody rings), and the tab in front takes the lock over from one in the background, so the
  // dashboard you are looking at is the one that rings. Without Web Locks every tab rings (older browsers).
  let release: (() => void) | null = null; let holding = false; let retry: ReturnType<typeof setTimeout> | null = null;
  const visible = () => document.visibilityState === "visible";
  const later = (ms: number) => { if (retry) clearTimeout(retry); retry = setTimeout(() => attempt(false), ms); };
  const attempt = (steal: boolean) => {
    if (stopped || holding) return;
    if (ringer.state() !== "ready") {
      // This tab cannot play, so it does not lead. Whether another tab does is still worth knowing:
      // if one holds the ring, the device rings there, and saying "cannot ring" here would be false.
      setTab({ leader: false });
      void navigator.locks.query().then((all) => {
        if (stopped || holding || ringer.state() === "ready") return;
        setTab({ elsewhere: Boolean(all.held?.some((l) => l.name === LOCK)) });
      }).catch(() => { /* cannot ask: keep what was last known */ });
      later(4000);
      return;
    }
    holding = true;
    void navigator.locks.request(LOCK, steal ? { steal: true } : { ifAvailable: true }, (lock) => {
      if (stopped || ringer.state() !== "ready") return Promise.resolve();
      if (!lock) { setTab({ leader: false, elsewhere: true }); return Promise.resolve(); }
      setTab({ leader: true, elsewhere: false });
      return new Promise<void>((resolve) => { release = resolve; });
    }).then(() => false, () => true /* taken over by the tab in front (AbortError) */)
      .then((taken) => { holding = false; release = null; if (!stopped) { setTab(taken ? { leader: false, elsewhere: true } : { leader: false }); later(4000); } });
  };
  const claim = (steal: boolean) => { if (steal && holding && tab.leader) return; if (holding) release?.(); attempt(steal); };
  claimRing = claim;
  // Sound just became available (or went away) in this tab: re-run the election.
  let last = ringer.state();
  const offSound = ringer.subscribe(() => {
    const now = ringer.state();
    if (now === last) return;
    last = now;
    if (now !== "ready") claim(false); else if (!tab.leader) claim(visible());
  });
  const onVisible = () => { if (visible() && !tab.leader) attempt(true); };
  document.addEventListener("visibilitychange", onVisible);
  attempt(visible());

  return () => {
    stopped = true; offSound(); document.removeEventListener("visibilitychange", onVisible);
    if (retry) clearTimeout(retry); if (courierRetry) clearTimeout(courierRetry);
    release?.(); courierRelease?.(); claimRing = () => {};
    tab = UNDECIDED;
  };
}

/**
 * The page's ringer plus the rules around it: sound must be allowed by the browser (usually a tap), the
 * device may be muted, and only one tab per browser plays (a Web Lock elects it) so several open
 * dashboards never ring over each other. `setRinging(true)` means "an alert is live"; the hook decides
 * whether sound actually plays. Every component that calls it sees the same sound state, the same
 * election and the same ringing: the status on screen is read from what the ringing itself uses.
 */
export function useRinger() {
  const ringer = getRinger();
  const id = React.useId();
  const [sound, setSound] = React.useState<SoundState | "unknown">("unknown");
  const { leader, elsewhere, courier } = React.useSyncExternalStore(subscribeTab, readTab, readTabServer);
  const prefs = useAlertPrefs();
  const hydrate = useAlertPrefs((s) => s.hydrate);

  React.useEffect(() => { hydrate(); listenAlertPrefs(); }, [hydrate]);
  // A reload loses the previous page's unlocked sound, and nothing remembered could vouch for the new
  // page, so the browser is asked afresh: `sound` stays "unknown" until it has answered.
  React.useEffect(() => {
    let gone = false;
    void ringer.probe().then(() => { if (!gone) setSound(ringer.state()); });
    return () => { gone = true; };
  }, [ringer]);
  React.useEffect(() => ringer.subscribe(() => setSound(ringer.state())), [ringer]);

  // Where the browser does want a gesture, any click or key press in the tab counts, so nobody has to
  // find the Enable button again after refreshing.
  React.useEffect(() => {
    const go = () => { if (ringer.state() === "locked") void ringer.unlock().then(() => setSound(ringer.state())); };
    // touchend: on an iPhone a touch that ends in a scroll is not a click, but it still unlocks sound.
    const events = ["pointerdown", "touchend", "click", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, go, true));
    return () => events.forEach((e) => window.removeEventListener(e, go, true));
  }, [ringer]);

  // The page's one election (see TabLocks) runs while any component on it uses the ringer.
  React.useEffect(() => {
    if (users++ === 0) stopLocks = startLocks();
    return () => { if (--users === 0) { stopLocks?.(); stopLocks = null; } };
  }, []);
  /** Make this tab the one that rings (the chip's "Ring here"). */
  const claim = React.useCallback(() => claimRing(true), []);

  React.useEffect(() => { applyRing(); }, [prefs.muted, prefs.ringtone, sound, leader]);
  React.useEffect(() => () => { wanting.delete(id); applyRing(); }, [id]);

  const setRinging = React.useCallback((on: boolean) => { if (on) wanting.add(id); else wanting.delete(id); applyRing(); }, [id]);
  const unlock = React.useCallback(async () => { const ok = await ringer.unlock(); setSound(ringer.state()); applyRing(); return ok; }, [ringer]);
  const test = React.useCallback((key?: RingtoneKey) => ringer.preview(key ?? useAlertPrefs.getState().ringtone), [ringer]);
  const ping = React.useCallback(() => { if (!useAlertPrefs.getState().muted && readTab().leader) ringer.ping(); }, [ringer]);

  return { sound, leader, elsewhere, courier, playing: ringer.playing, muted: prefs.muted, ringtone: prefs.ringtone, hydrated: prefs.hydrated,
    setMuted: prefs.setMuted, setRingtone: prefs.setRingtone, setRinging, unlock, test, ping, claim };
}
