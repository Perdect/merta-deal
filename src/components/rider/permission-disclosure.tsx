"use client";
import * as React from "react";
import { create } from "zustand";
import { Camera, Clock, Eye, MapPin, MapPinOff, Navigation, ShieldCheck } from "lucide-react";
import { BottomSheet } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { useT, type RiderLang } from "@/lib/rider-i18n";
import { cn } from "@/lib/utils";

/**
 * What the rider is told, and agrees to, before the phone can ask for a permission (Google Play's User Data
 * policy: a prominent disclosure inside the app, with consent, before personal or sensitive data is collected).
 *
 * Location: shown before the first location prompt on this phone (the first "Go online", or the moment the app
 * opens for a rider who is already online or holds a delivery). Camera: one small sheet before the first
 * delivery photo. Both are remembered on the phone only, with a version number: raising the number below makes
 * every phone ask again, so do that whenever what the text says about the data changes.
 *
 * Every sentence here states what the code does (see android/store-listing/rider-permissions-audit.md for the
 * file and line behind each one). Change the code and the sentence together, never the sentence alone.
 */
export const LOCATION_CONSENT_KEY = "md-rider-consent-location";
export const LOCATION_CONSENT_VERSION = 1;
export const CAMERA_CONSENT_KEY = "md-rider-consent-camera";
export const CAMERA_CONSENT_VERSION = 1;
/** The public page the sheets link to. */
export const RIDER_PRIVACY_HREF = "/rider-privacy";

/* The disclosures' own lines, English and Hindi, kept beside the component (like the photo step's). */
const COPY = {
  en: {
    locTitle: "MD Rider uses your location",
    locLead: "MD Rider collects your phone's precise location to offer you nearby orders, show your route, and let the shop and the customer see the delivery on the map. It is collected only while you are online or on a delivery and the app is open on your screen. It is not collected in the background or when the app is closed.",
    whatLabel: "What is collected",
    locWhat: "Your phone's precise location (GPS).",
    whenLabel: "When",
    locWhen: "Only while you are online or on a delivery, and only while the app is open on your screen. It stops when you go offline with no delivery in hand.",
    whyLabel: "Why",
    locWhy: "To offer you orders near you, to show the route to the customer, and to show where the delivery is. The path of each delivery is saved with that order.",
    whoLabel: "Who sees it",
    locWho: "Merta Deal shop staff. A customer sees it only while you are bringing their order. Your position is sent to Google Maps to work out the road route.",
    locOff: "You can stop this at any time: go offline when you have no delivery in hand, or switch off Location for MD Rider in the phone's settings. Without location you cannot go online or receive orders.",
    policy: "Read the Rider Privacy Policy",
    agree: "Agree and continue",
    later: "Not now",
    locNext: "Next, your phone will ask to allow location. Choose “While using the app” and keep “Precise” on.",
    locDeclined: "Location is needed to receive orders. You are still offline.",
    locDeclinedTitle: "Location not shared",
    bannerTitle: "Location is off on this phone.",
    bannerBody: "New orders, the route and the customer's map need it.",
    bannerAction: "Turn on",
    gpsOff: "Location is off: you chose Not now.",
    camTitle: "Photo of the delivered order",
    camLead: "MD Rider saves the photo that you take of the delivered order at the customer's door, as proof of delivery.",
    camWhat: "The photo you take of the order at the door. The camera opens only when you tap Take photo. No faces or ID cards are needed.",
    camWhy: "Proof that the order was delivered.",
    camWho: "Merta Deal shop staff and the customer of that order.",
    camClean: "Before the photo leaves your phone, the app removes the file's hidden details (GPS position, phone model, time). Only the picture is saved.",
    camNext: "Your phone may ask to allow the camera.",
    camAgree: "OK, open camera",
  },
  hi: {
    locTitle: "MD Rider आपकी लोकेशन इस्तेमाल करता है",
    locLead: "MD Rider आपके फ़ोन की सटीक लोकेशन लेता है, ताकि आपको पास के ऑर्डर मिलें, रास्ता दिखे, और दुकान व ग्राहक डिलीवरी को नक्शे पर देख सकें। लोकेशन सिर्फ़ तब ली जाती है जब आप ऑनलाइन हों या डिलीवरी पर हों और ऐप स्क्रीन पर खुला हो। बैकग्राउंड में या ऐप बंद होने पर लोकेशन नहीं ली जाती।",
    whatLabel: "क्या लिया जाता है",
    locWhat: "आपके फ़ोन की सटीक लोकेशन (GPS)।",
    whenLabel: "कब",
    locWhen: "सिर्फ़ जब आप ऑनलाइन हों या डिलीवरी पर हों, और ऐप स्क्रीन पर खुला हो। ऑफ़लाइन होने पर, जब हाथ में कोई डिलीवरी न हो, यह रुक जाती है।",
    whyLabel: "क्यों",
    locWhy: "आपको पास के ऑर्डर देने, ग्राहक तक का रास्ता दिखाने और डिलीवरी कहाँ है यह दिखाने के लिए। हर डिलीवरी का रास्ता उस ऑर्डर के साथ सेव होता है।",
    whoLabel: "कौन देखता है",
    locWho: "Merta Deal दुकान का स्टाफ़। ग्राहक सिर्फ़ तब देखता है जब आप उसका ऑर्डर ला रहे हों। सड़क का रास्ता निकालने के लिए आपकी लोकेशन Google Maps को भेजी जाती है।",
    locOff: "आप इसे कभी भी रोक सकते हैं: जब हाथ में कोई डिलीवरी न हो तब ऑफ़लाइन हो जाएँ, या फ़ोन की सेटिंग में MD Rider की लोकेशन बंद कर दें। लोकेशन के बिना आप ऑनलाइन नहीं हो सकते और ऑर्डर नहीं मिलेंगे।",
    policy: "राइडर प्राइवेसी पॉलिसी पढ़ें",
    agree: "सहमत हूँ, आगे बढ़ें",
    later: "अभी नहीं",
    locNext: "इसके बाद फ़ोन लोकेशन की अनुमति माँगेगा। “While using the app” (ऐप इस्तेमाल करते समय) चुनें और “Precise” (सटीक) चालू रखें।",
    locDeclined: "ऑर्डर पाने के लिए लोकेशन ज़रूरी है। आप अभी ऑफ़लाइन हैं।",
    locDeclinedTitle: "लोकेशन साझा नहीं हुई",
    bannerTitle: "इस फ़ोन पर लोकेशन बंद है।",
    bannerBody: "नए ऑर्डर, रास्ते और ग्राहक के नक्शे के लिए यह ज़रूरी है।",
    bannerAction: "चालू करें",
    gpsOff: "लोकेशन बंद है: आपने “अभी नहीं” चुना था।",
    camTitle: "पहुँचाए गए ऑर्डर की फ़ोटो",
    camLead: "MD Rider वह फ़ोटो सेव करता है जो आप ग्राहक के दरवाज़े पर पहुँचाए गए ऑर्डर की लेते हैं। यह डिलीवरी का सबूत है।",
    camWhat: "दरवाज़े पर रखे ऑर्डर की आपकी ली हुई फ़ोटो। कैमरा तभी खुलता है जब आप “फ़ोटो लें” दबाते हैं। चेहरा या पहचान पत्र नहीं चाहिए।",
    camWhy: "इस बात का सबूत कि ऑर्डर पहुँचा दिया गया।",
    camWho: "Merta Deal दुकान का स्टाफ़ और उस ऑर्डर का ग्राहक।",
    camClean: "फ़ोटो आपके फ़ोन से जाने से पहले ऐप फ़ाइल की छिपी जानकारी (GPS लोकेशन, फ़ोन का मॉडल, समय) हटा देता है। सिर्फ़ तस्वीर सेव होती है।",
    camNext: "फ़ोन कैमरे की अनुमति माँग सकता है।",
    camAgree: "ठीक है, कैमरा खोलें",
  },
} satisfies Record<RiderLang, Record<string, string>>;

/** A sheet's title, its two buttons and the line above them (also what `/dev-preview/rider-permissions` prints). */
export function disclosureWords(kind: "location" | "camera", lang: RiderLang): { title: string; agree: string; later: string; note: string } {
  const c = COPY[lang];
  return kind === "location" ? { title: c.locTitle, agree: c.agree, later: c.later, note: c.locNext } : { title: c.camTitle, agree: c.camAgree, later: c.later, note: c.camNext };
}
/** The lines the online switch and the GPS sender show when the rider chose "Not now". */
export const locationDeclinedLine = (lang: RiderLang) => COPY[lang].locDeclined;
export const locationDeclinedTitle = (lang: RiderLang) => COPY[lang].locDeclinedTitle;
export const locationOffNote = (lang: RiderLang) => COPY[lang].gpsOff;

/* ------------------------------------------------------------------ what this phone has agreed to */
// A phone whose storage cannot be written (private mode) remembers the answer until the app is closed.
const memory = new Set<string>();
function readConsent(key: string, version: number): boolean {
  if (memory.has(`${key}:${version}`)) return true;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const saved = JSON.parse(raw) as { v?: unknown } | null;
    return typeof saved?.v === "number" && saved.v >= version;
  } catch { return false; }
}
function writeConsent(key: string, version: number) {
  memory.add(`${key}:${version}`);
  try { localStorage.setItem(key, JSON.stringify({ v: version, at: new Date().toISOString() })); } catch { /* private mode: kept in memory only */ }
}
export const hasLocationConsent = () => typeof window !== "undefined" && readConsent(LOCATION_CONSENT_KEY, LOCATION_CONSENT_VERSION);
export const hasCameraConsent = () => typeof window !== "undefined" && readConsent(CAMERA_CONSENT_KEY, CAMERA_CONSENT_VERSION);
export const rememberCameraConsent = () => writeConsent(CAMERA_CONSENT_KEY, CAMERA_CONSENT_VERSION);

type DisclosureState = {
  /** Location may be asked of the phone: the rider agreed on this phone, or the phone had allowed it already. */
  locationOk: boolean;
  /** The location sheet is on screen. */
  open: boolean;
  /** "Not now" was the last answer since the app was opened: the sheet does not come back by itself. */
  declined: boolean;
  /** How many places can draw the sheet right now (the rider shell mounts one). */
  hosts: number;
};
const useDisclosure = create<DisclosureState>(() => ({ locationOk: hasLocationConsent(), open: false, declined: false, hosts: 0 }));

/** What the browser says about location for this site, when it can tell. `null` = it cannot (older iPhones). */
async function locationPermission(): Promise<PermissionState | null> {
  try {
    if (typeof navigator === "undefined" || !navigator.permissions?.query) return null;
    const status = await Promise.race([
      navigator.permissions.query({ name: "geolocation" }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    return status ? status.state : null;
  } catch { return null; }
}

let waiting: ((ok: boolean) => void)[] = [];
function settleLocation(ok: boolean) {
  if (ok) writeConsent(LOCATION_CONSENT_KEY, LOCATION_CONSENT_VERSION);
  useDisclosure.setState((s) => ({ open: false, locationOk: ok || s.locationOk, declined: !ok }));
  const list = waiting; waiting = [];
  list.forEach((resolve) => resolve(ok));
}

/**
 * Resolves true when the app may call the phone's location now. No sheet when the rider has agreed on this
 * phone before, or when the phone already allows location (then no prompt can appear: the permission was given
 * earlier). Otherwise the disclosure opens and the answer is the rider's: Agree (remembered on the phone, the
 * real permission prompt follows from the caller's own request) or Not now. `auto` is the app asking by itself
 * (a rider already online when the app opens): it does not reopen a sheet the rider has just answered Not now.
 */
export async function ensureLocationConsent(opts?: { auto?: boolean; lang?: RiderLang }): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (useDisclosure.getState().locationOk) return true;
  if (hasLocationConsent()) { useDisclosure.setState({ locationOk: true }); return true; }
  if ((await locationPermission()) === "granted") { useDisclosure.setState({ locationOk: true, declined: false }); return true; }
  const now = useDisclosure.getState();
  if (now.locationOk) return true;
  if (opts?.auto && now.declined) return false;
  if (now.hosts === 0) {
    // No sheet is mounted on this screen: the same words in the browser's own dialog, never a silent yes.
    const c = COPY[opts?.lang ?? "en"];
    const ok = window.confirm(`${c.locTitle}\n\n${c.locLead}\n\n${c.locWho}`);
    settleLocation(ok);
    return ok;
  }
  return new Promise<boolean>((resolve) => { waiting.push(resolve); useDisclosure.setState({ open: true }); });
}

/**
 * For the GPS sender: `ok` turns true once location may be asked of the phone. While it is wanted and not yet
 * allowed, the disclosure is opened once by itself; after "Not now" (`declined`) it waits for the rider to ask.
 */
export function useLocationGate(wanted: boolean): { ok: boolean; declined: boolean } {
  const { lang } = useT();
  const ok = useDisclosure((s) => s.locationOk);
  const declined = useDisclosure((s) => s.declined);
  React.useEffect(() => {
    if (!wanted || ok) return;
    void ensureLocationConsent({ auto: true, lang });
    // The language only words the fallback dialog; a change of language must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, ok]);
  return { ok, declined };
}

/* ------------------------------------------------------------------ the sheets */
function Fact({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-brand-700" aria-hidden>{icon}</span>
      <p className="min-w-0 flex-1 text-[15px] leading-snug text-ink-2"><span className="block text-[13px] font-bold text-ink">{label}</span>{children}</p>
    </li>
  );
}

const policyLink = "inline-flex min-h-11 items-center text-[15px] font-bold text-brand-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600";

/** The location disclosure's words, without the sheet around them (the sheet and the preview page both draw this). */
export function LocationDisclosureBody({ lang }: { lang: RiderLang }) {
  const c = COPY[lang];
  return (
    <div className="space-y-4 pt-1">
      <p className="text-[16px] font-semibold leading-snug text-ink">{c.locLead}</p>
      <ul className="space-y-3">
        <Fact icon={<MapPin className="h-5 w-5" />} label={c.whatLabel}>{c.locWhat}</Fact>
        <Fact icon={<Clock className="h-5 w-5" />} label={c.whenLabel}>{c.locWhen}</Fact>
        <Fact icon={<Navigation className="h-5 w-5" />} label={c.whyLabel}>{c.locWhy}</Fact>
        <Fact icon={<Eye className="h-5 w-5" />} label={c.whoLabel}>{c.locWho}</Fact>
      </ul>
      <p className="rounded-2xl bg-surface-2 px-3.5 py-3 text-[14px] font-medium leading-snug text-ink-2">{c.locOff}</p>
      <a href={RIDER_PRIVACY_HREF} target="_blank" rel="noopener" className={policyLink}>{c.policy}</a>
    </div>
  );
}

/** The two answers. Agree leads; Not now is a full-size button too, never a faint link. */
export function DisclosureActions({ agree, later, note, onAgree, onLater }: { agree: string; later: string; note?: string; onAgree: () => void; onLater: () => void }) {
  return (
    <div className="space-y-2.5">
      {note ? <p className="text-[13px] font-medium leading-snug text-ink-3">{note}</p> : null}
      <Button fullWidth size="lg" className="h-13 rounded-2xl text-[17px]" onClick={onAgree}>{agree}</Button>
      <Button fullWidth size="lg" variant="outline" className="h-12 rounded-2xl text-[16px]" onClick={onLater}>{later}</Button>
    </div>
  );
}

/**
 * The answers stay in view while the text above them scrolls: they stick to the bottom edge of the sheet's own
 * scrolling box. (The sheet's `footer` slot is not used: with a long text it makes the sheet taller than a
 * small phone's screen and pushes the title off the top.)
 */
function SheetActions({ children }: { children: React.ReactNode }) {
  return <div className="sticky bottom-0 -mx-5 mt-4 border-t border-line bg-card px-5 pt-3 pb-1">{children}</div>;
}

/** The location disclosure as a sheet. Closing it any other way (the cross, the phone's Back) is "Not now". */
export function LocationDisclosureSheet({ open, lang, onAgree, onLater }: { open: boolean; lang: RiderLang; onAgree: () => void; onLater: () => void }) {
  const w = disclosureWords("location", lang);
  return (
    <BottomSheet open={open} onClose={onLater} title={w.title} className={cn(lang === "hi" && "font-hindi")}>
      <div lang={lang === "hi" ? "hi" : "en-IN"}>
        <LocationDisclosureBody lang={lang} />
        <SheetActions><DisclosureActions agree={w.agree} later={w.later} note={w.note} onAgree={onAgree} onLater={onLater} /></SheetActions>
      </div>
    </BottomSheet>
  );
}

/** The camera disclosure's words (one small sheet before the first delivery photo on this phone). */
export function CameraDisclosureBody({ lang }: { lang: RiderLang }) {
  const c = COPY[lang];
  return (
    <div className="space-y-4 pt-1">
      <p className="text-[16px] font-semibold leading-snug text-ink">{c.camLead}</p>
      <ul className="space-y-3">
        <Fact icon={<Camera className="h-5 w-5" />} label={c.whatLabel}>{c.camWhat}</Fact>
        <Fact icon={<ShieldCheck className="h-5 w-5" />} label={c.whyLabel}>{c.camWhy}</Fact>
        <Fact icon={<Eye className="h-5 w-5" />} label={c.whoLabel}>{c.camWho}</Fact>
      </ul>
      <p className="rounded-2xl bg-surface-2 px-3.5 py-3 text-[14px] font-medium leading-snug text-ink-2">{c.camClean}</p>
      <a href={RIDER_PRIVACY_HREF} target="_blank" rel="noopener" className={policyLink}>{c.policy}</a>
    </div>
  );
}

/**
 * The camera disclosure as a sheet. `onAgree` runs inside the tap, so the caller can open the camera from it
 * (a phone only opens the camera from a tap). The caller records the answer with `rememberCameraConsent()`.
 */
export function CameraDisclosureSheet({ open, lang, onAgree, onLater }: { open: boolean; lang: RiderLang; onAgree: () => void; onLater: () => void }) {
  const w = disclosureWords("camera", lang);
  return (
    <BottomSheet open={open} onClose={onLater} title={w.title} className={cn(lang === "hi" && "font-hindi")}>
      <div lang={lang === "hi" ? "hi" : "en-IN"}>
        <CameraDisclosureBody lang={lang} />
        <SheetActions><DisclosureActions agree={w.agree} later={w.later} note={w.note} onAgree={onAgree} onLater={onLater} /></SheetActions>
      </div>
    </BottomSheet>
  );
}

/** One line for a rider who is online (or on a delivery) but answered "Not now": what is off, and the way back. */
export function LocationOffBanner({ lang, onTurnOn, className }: { lang: RiderLang; onTurnOn: () => void; className?: string }) {
  const c = COPY[lang];
  return (
    <div role="region" aria-label={c.bannerTitle} className={cn("mb-3 flex items-center gap-3 rounded-[20px] bg-danger-50 px-3.5 py-3", className)}>
      <MapPinOff className="h-5 w-5 shrink-0 text-danger" aria-hidden />
      <p className="min-w-0 flex-1 text-[15px] leading-snug text-ink"><span className="font-bold">{c.bannerTitle}</span> <span className="text-ink-2">{c.bannerBody}</span></p>
      <Button size="sm" className="h-11 shrink-0 rounded-xl px-4 text-[15px]" onClick={onTurnOn}>{c.bannerAction}</Button>
    </div>
  );
}

/**
 * Mounted once in the rider shell. Draws the location sheet whenever `ensureLocationConsent()` asks for it, and
 * the "Location is off" line while location is wanted (`wanted`: online or on a delivery) but the rider's last
 * answer was Not now. It asks the phone for nothing itself: the caller's own location request follows an Agree.
 */
export function LocationDisclosure({ wanted }: { wanted: boolean }) {
  const { lang } = useT();
  const open = useDisclosure((s) => s.open);
  const ok = useDisclosure((s) => s.locationOk);
  const declined = useDisclosure((s) => s.declined);
  React.useEffect(() => {
    useDisclosure.setState((s) => ({ hosts: s.hosts + 1 }));
    return () => {
      useDisclosure.setState((s) => ({ hosts: Math.max(0, s.hosts - 1) }));
      // The screen that could show the sheet is going: an answer still waited for is "Not now".
      if (useDisclosure.getState().hosts === 0 && waiting.length) settleLocation(false);
    };
  }, []);
  return (
    <>
      {wanted && !ok && declined && !open ? <LocationOffBanner lang={lang} onTurnOn={() => void ensureLocationConsent({ lang })} /> : null}
      <LocationDisclosureSheet open={open} lang={lang} onAgree={() => settleLocation(true)} onLater={() => settleLocation(false)} />
    </>
  );
}
