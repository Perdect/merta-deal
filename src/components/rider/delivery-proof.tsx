"use client";
import * as React from "react";
import { Camera, Check, ImageOff, Loader2, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useT, type RiderLang } from "@/lib/rider-i18n";
import { cn, friendlyError, formatTime } from "@/lib/utils";
import { CameraDisclosureSheet, hasCameraConsent, rememberCameraConsent } from "./permission-disclosure";

/** What the server says about this delivery's photo (0074, `rider_delivery_proof_state`). Never holds a code. */
export type ProofState = {
  required: boolean; done: boolean; has_photo: boolean; uploaded_at: string | null; waived: boolean;
  photos_used: number; photos_left: number; locked: boolean; path_prefix: string; max_bytes: number; mime_types: string[];
};
/**
 * What the code step needs to know. `known` is false until the server has answered; `off` means the
 * database has no photo step (before migration 0074), so the step is not drawn or counted at all.
 */
export type ProofStatus = { known: boolean; required: boolean; done: boolean; off?: boolean };
/** "Take the photo first", in the rider's language: the line under a Complete button that is waiting for it. */
export const proofNeededLine = (lang: RiderLang) => COPY[lang].needFirst;

const BUCKET = "delivery-proofs";
const LONG_EDGE = 1600;

/* The photo step's own lines, English and Hindi, kept beside the component. */
const COPY = {
  en: {
    title: "Photo of the delivered order",
    optional: "optional",
    hint: "Take one clear photo of the bag at the door. No faces or ID cards needed.",
    take: "Take photo",
    retake: "Take again",
    saving: "Saving the photo…",
    saved: "Photo saved",
    savedAt: "Photo saved · {time}",
    waived: "Merta Deal has allowed this delivery without a photo.",
    offline: "No internet. The photo can be saved once you are back online.",
    loading: "Checking…",
    loadFailed: "Couldn't check the photo step.",
    retry: "Try again",
    uploadFailed: "The photo was not saved.",
    tryUpload: "Try saving again",
    notImage: "That is not a picture. Take a photo with the camera.",
    cantRead: "The phone could not read that photo. Take it again.",
    noMore: "No more photos can be taken for this delivery.",
    camera: "If the camera does not open, allow Camera for this app in your phone's settings and try again.",
    needFirst: "Take the photo first.",
    alt: "The photo you took of the delivered order",
  },
  hi: {
    title: "पहुँचाए गए ऑर्डर की फ़ोटो",
    optional: "ज़रूरी नहीं",
    hint: "दरवाज़े पर रखे बैग की एक साफ़ फ़ोटो लें। चेहरा या पहचान पत्र नहीं चाहिए।",
    take: "फ़ोटो लें",
    retake: "दोबारा लें",
    saving: "फ़ोटो सेव हो रही है…",
    saved: "फ़ोटो सेव हो गई",
    savedAt: "फ़ोटो सेव हो गई · {time}",
    waived: "Merta Deal ने यह डिलीवरी बिना फ़ोटो के पूरी करने दी है।",
    offline: "इंटरनेट नहीं है। इंटरनेट आने पर फ़ोटो सेव होगी।",
    loading: "जाँच हो रही है…",
    loadFailed: "फ़ोटो वाला चरण नहीं खुल पाया।",
    retry: "फिर कोशिश करें",
    uploadFailed: "फ़ोटो सेव नहीं हुई।",
    tryUpload: "फिर से सेव करें",
    notImage: "यह तस्वीर नहीं है। कैमरे से फ़ोटो लें।",
    cantRead: "फ़ोन यह फ़ोटो नहीं पढ़ पाया। दोबारा लें।",
    noMore: "इस डिलीवरी के लिए और फ़ोटो नहीं ली जा सकती।",
    camera: "कैमरा न खुले तो फ़ोन की सेटिंग में इस ऐप को कैमरा की अनुमति दें और फिर कोशिश करें।",
    needFirst: "पहले फ़ोटो लें।",
    alt: "पहुँचाए गए ऑर्डर की आपकी ली हुई फ़ोटो",
  },
} satisfies Record<RiderLang, Record<string, string>>;

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
const isMissing = (e: { message: string; code?: string }) => e.code === "PGRST202" || e.code === "42883" || /could not find the function|does not exist/i.test(e.message);
const randomName = () => { const b = new Uint8Array(12); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); };

/**
 * Draws the picture onto a canvas no longer than 1600 px and saves that as a JPEG. Two reasons: a phone
 * photo is 3-8 MB and the rider is on mobile data at a doorstep, and a re-drawn picture carries none of the
 * original file's metadata (GPS position, phone model, time), so nothing but the picture is stored.
 */
async function shrink(file: File, maxBytes: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions).catch(() => null);
  let source: CanvasImageSource; let w: number; let h: number; let done = () => {};
  if (bitmap) { source = bitmap; w = bitmap.width; h = bitmap.height; done = () => bitmap.close(); }
  else {
    const url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("unreadable")); img.src = url; });
    source = img; w = img.naturalWidth; h = img.naturalHeight; done = () => URL.revokeObjectURL(url);
  }
  if (!w || !h) { done(); throw new Error("unreadable"); }
  try {
    for (const [edge, quality] of [[LONG_EDGE, 0.82], [LONG_EDGE, 0.6], [1100, 0.6]] as const) {
      const scale = Math.min(1, edge / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("unreadable");
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
      if (blob && blob.size <= maxBytes) return blob;
    }
    throw new Error("too_large");
  } finally { done(); }
}

/**
 * The rider's photo of the delivered order (0074). The picture goes from this phone straight into the
 * private `delivery-proofs` bucket under `<order>/<assignment>/`, where the storage rules admit only the
 * rider who holds that delivery right now; `rider_attach_delivery_proof` then records it against the order
 * after checking the file really is there, is theirs, is a picture and is small enough. Nothing is queued:
 * without a connection the photo is simply not saved, and the step says so. Renders nothing while the
 * database has no photo step (before the migration is applied).
 *
 * The first photo on a phone is preceded by one small sheet (`CameraDisclosureSheet`): what is captured, why,
 * who can see it, and that the file's hidden details are removed before it leaves the phone. The camera is
 * opened from that sheet's own button, inside the tap.
 */
export function DeliveryProof({ assignmentId, online, disabled, heading, className, attention, onStatus, preview: fixture }: {
  assignmentId: string; online: boolean; disabled?: boolean;
  /** `/dev-preview/rider` only: a fixed answer, so the card can be drawn without a delivery. Nothing is read or saved. */
  preview?: ProofState;
  /** The step's number badge, drawn by the code step so the numbering stays in one place. */
  heading?: (done: boolean) => React.ReactNode;
  className?: string;
  /** The server refused completion for want of a photo: draw the card as the thing to do now. */
  attention?: boolean;
  onStatus: (s: ProofStatus) => void;
}) {
  const { lang } = useT();
  const c = COPY[lang];
  const [state, setState] = React.useState<ProofState | null>(fixture ?? null);
  const [phase, setPhase] = React.useState<"loading" | "off" | "error" | "ready">(fixture ? "ready" : "loading");
  const [work, setWork] = React.useState<"idle" | "saving">("idle");
  const [problem, setProblem] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  // A picture that was taken but not saved yet: "Try saving again" sends the same one, no second photo.
  const pending = React.useRef<{ blob: Blob; path: string } | null>(null);
  const [hasPending, setHasPending] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  // The camera disclosure, once per phone (the preview's fixture card opens the picker directly, as before).
  const [asking, setAsking] = React.useState(false);
  const openCamera = () => { if (fixture || hasCameraConsent()) fileRef.current?.click(); else setAsking(true); };
  const rootRef = React.useRef<HTMLElement>(null);
  const report = React.useRef(onStatus);
  React.useEffect(() => { report.current = onStatus; });

  const load = React.useCallback(async () => {
    if (fixture) { report.current({ known: true, required: fixture.required, done: fixture.done }); return fixture; }
    const supabase = createClient();
    const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;
    const { data, error } = await rpc("rider_delivery_proof_state", { p_assignment_id: assignmentId });
    if (error) {
      if (isMissing(error)) { setPhase("off"); report.current({ known: true, required: false, done: false, off: true }); return null; }
      setPhase((p) => (p === "ready" ? p : "error"));
      return null;
    }
    const s = data as ProofState;
    setState(s); setPhase("ready");
    report.current({ known: true, required: Boolean(s.required), done: Boolean(s.done) });
    return s;
  }, [assignmentId, fixture]);
  React.useEffect(() => { const first = setTimeout(() => void load(), 0); return () => clearTimeout(first); }, [load]);
  // Back online, or back to the app: the server's answer may have changed (a staff waiver, a saved photo).
  React.useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("online", again); document.addEventListener("visibilitychange", again);
    return () => { window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, [load]);
  React.useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  React.useEffect(() => { if (attention) rootRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [attention]);

  // A photo saved earlier (the app was reopened): show it through a short-lived signed link, if the phone can get one.
  const [savedLink, setSavedLink] = React.useState<{ for: string; url: string } | null>(null);
  const savedFor = state?.has_photo && !preview ? state.uploaded_at : null;
  const saved = savedLink && savedLink.for === savedFor ? savedLink.url : null;
  React.useEffect(() => {
    if (!savedFor || fixture) return;
    let live = true;
    (async () => {
      const supabase = createClient();
      const { data: row } = await (supabase.from("delivery_proofs" as never) as unknown as { select: (c: string) => { eq: (k: string, v: string) => { eq: (k: string, v: string) => { is: (k: string, v: null) => { maybeSingle: () => PromiseLike<{ data: { storage_path: string | null } | null }> } } } } })
        .select("storage_path").eq("assignment_id", assignmentId).eq("kind", "photo").is("superseded_at", null).maybeSingle();
      if (!row?.storage_path || !live) return;
      const { data } = await supabase.storage.from(BUCKET).createSignedUrl(row.storage_path, 300);
      if (live && data?.signedUrl) setSavedLink({ for: savedFor, url: data.signedUrl });
    })().catch(() => undefined);
    return () => { live = false; };
  }, [savedFor, assignmentId, fixture]);

  // One save at a time: a second tap on "Try saving again" while the first is still uploading sends nothing.
  const saving = React.useRef(false);
  const save = async (blob: Blob, path: string) => {
    if (saving.current) return;
    if (fixture) { pending.current = null; setHasPending(false); setWork("idle"); const next = { ...fixture, done: true, has_photo: true, uploaded_at: new Date().toISOString() }; setState(next); report.current({ known: true, required: next.required, done: true }); return; }
    if (!navigator.onLine) { setWork("idle"); setProblem(c.offline); return; }
    saving.current = true; setWork("saving"); setProblem(null);
    try {
      const supabase = createClient();
      const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
      // "Already exists": the upload itself got through on an earlier try and only the record is missing.
      if (up.error && !/already exists|duplicate/i.test(up.error.message)) {
        setProblem(/row-level security|not authorized|unauthorized|403/i.test(up.error.message) ? friendlyError({ message: "FORBIDDEN" }) : friendlyError(up.error));
        return;
      }
      const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;
      const { error } = await rpc("rider_attach_delivery_proof", { p_assignment_id: assignmentId, p_path: path });
      if (error) { setProblem(friendlyError(error)); return; }
      pending.current = null; setHasPending(false);
      await load();
    } catch (e) {
      setProblem(friendlyError(e));
    } finally { saving.current = false; setWork("idle"); }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // the same file can be picked again after a failure
    if (!file || !state) return;
    if (file.type && !file.type.startsWith("image/")) { setProblem(c.notImage); return; }
    setWork("saving"); setProblem(null);
    let blob: Blob;
    try { blob = await shrink(file, state.max_bytes); }
    catch (err) { setWork("idle"); setProblem(err instanceof Error && err.message === "too_large" ? friendlyError({ message: "PROOF_TOO_LARGE" }) : c.cantRead); return; }
    const path = `${state.path_prefix}${randomName()}.jpg`;
    pending.current = { blob, path }; setHasPending(true);
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
    await save(blob, path);
  };

  if (phase === "off") return null;
  const done = Boolean(state?.done);
  const busy = work === "saving";
  const canTake = Boolean(state) && !state!.locked && !state!.waived && state!.photos_left > 0;
  const shown = preview ?? saved;
  const title = (
    <div className="flex items-center gap-2.5">
      {heading ? heading(done) : null}
      <p className="text-[17px] font-extrabold text-ink">{c.title}{state && !state.required && !done ? <span className="ml-2 text-[13px] font-semibold text-ink-3">({c.optional})</span> : null}</p>
    </div>
  );

  return (
    <section ref={rootRef} className={cn("scroll-mb-4", className)} aria-live="polite">
      {title}
      {phase === "loading" ? (
        <p className="mt-2.5 flex min-h-14 items-center gap-2 rounded-2xl bg-surface-2 px-3.5 text-[15px] font-semibold text-ink-3"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />{c.loading}</p>
      ) : phase === "error" || !state ? (
        <div className="mt-2.5 rounded-2xl bg-warning-50 p-3.5">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-ink"><ImageOff className="h-5 w-5 shrink-0 text-warning" aria-hidden />{online ? c.loadFailed : c.offline}</p>
          <button type="button" onClick={() => { setPhase("loading"); void load(); }} className="mt-2.5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-card text-[15px] font-bold text-ink ring-1 ring-line active:opacity-80"><RefreshCw className="h-4 w-4" aria-hidden />{c.retry}</button>
        </div>
      ) : state.waived ? (
        <p className="mt-2.5 flex items-start gap-2 rounded-2xl bg-success-50 px-3.5 py-3 text-[15px] font-semibold text-success"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />{c.waived}</p>
      ) : (
        <div className={cn("mt-2.5 rounded-2xl border-2 bg-card p-3", done ? "border-success" : attention ? "border-danger" : "border-line")}>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={onFile} />
          {shown || done ? (
            <div className="flex items-center gap-3">
              {shown ? (
                // A local preview or a five-minute signed link: neither goes through the picture resizer.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shown} alt={c.alt} className="h-20 w-20 shrink-0 rounded-xl object-cover ring-1 ring-line" />
              ) : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-success-50 text-success" aria-hidden><Check className="h-7 w-7" /></span>}
              <div className="min-w-0 flex-1">
                {busy ? <p className="flex items-center gap-2 text-[15px] font-bold text-ink"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{c.saving}</p>
                  : done && !hasPending ? <p className="flex items-center gap-1.5 text-[15px] font-bold text-success"><Check className="h-4 w-4" aria-hidden />{state.uploaded_at ? c.savedAt.replace("{time}", formatTime(state.uploaded_at)) : c.saved}</p>
                  : <p className="text-[15px] font-bold text-danger">{c.uploadFailed}</p>}
                {!busy && hasPending ? (
                  <button type="button" disabled={disabled || !online} onClick={() => pending.current && void save(pending.current.blob, pending.current.path)} className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-3 text-[15px] font-bold text-white disabled:bg-surface-2 disabled:text-ink-3"><RefreshCw className="h-4 w-4" aria-hidden />{c.tryUpload}</button>
                ) : null}
                {!busy && canTake ? (
                  <button type="button" disabled={disabled || !online} onClick={openCamera} className="mt-1 min-h-11 text-[14px] font-bold text-brand-700 underline underline-offset-4 disabled:text-ink-4 disabled:no-underline">{c.retake}</button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <p className="text-[14px] font-semibold leading-snug text-ink-2">{c.hint}</p>
              <button type="button" disabled={disabled || busy || !online || !canTake} onClick={openCamera}
                className="mt-2.5 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-[17px] font-extrabold text-white select-none active:opacity-90 disabled:bg-surface-2 disabled:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Camera className="h-5 w-5" aria-hidden />}{busy ? c.saving : c.take}
              </button>
              {!canTake && !state.locked ? <p className="mt-2 text-[13px] font-semibold text-danger">{c.noMore}</p> : null}
              {attention && !busy ? <p className="mt-2 text-[14px] font-bold text-danger">{c.needFirst}</p> : null}
            </>
          )}
          {!online ? <p className="mt-2 flex items-center gap-1.5 text-[13px] font-semibold text-warning"><WifiOff className="h-4 w-4 shrink-0" aria-hidden />{c.offline}</p> : null}
          {problem ? <p role="alert" className="mt-2 text-[14px] font-semibold text-danger">{problem}</p> : null}
          {problem && !shown ? <p className="mt-1 text-[13px] text-ink-3">{c.camera}</p> : null}
        </div>
      )}
      <CameraDisclosureSheet open={asking} lang={lang} onLater={() => setAsking(false)}
        onAgree={() => { rememberCameraConsent(); setAsking(false); fileRef.current?.click(); }} />
    </section>
  );
}
