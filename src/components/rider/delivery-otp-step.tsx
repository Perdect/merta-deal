"use client";
import * as React from "react";
import { Check, Phone, PhoneOff, UserRound, CircleAlert, CircleCheck, LoaderCircle, MessageSquareX, ShieldCheck, RotateCw , Lock, MessageSquareWarning, Undo2 } from "lucide-react";
import type { RiderAssignment, RiderDeliveryCodeState } from "@/types/app";
import { verifyOtpAction, riderArrivedAction, resendDeliveryCodeAction, requestDeliveryCodeAction, type OtpResult, type OtpFailCode } from "@/lib/actions/rider";
import { createClient } from "@/lib/supabase/client";
import { useNetworkOnline } from "./rider-shell";
import { useNow } from "./use-now";
import { BottomSheet } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/states";
import { cn, formatINR } from "@/lib/utils";
import { site } from "@/config/site";
import { customerOf } from "./rider-utils";
import { UpiQr } from "@/components/shared/upi-qr";
import { useUpiDetails } from "@/hooks/use-upi-details";
import { useT, type TKey } from "@/lib/rider-i18n";
import { riderPayment, type RiderPayment } from "@/lib/rider-payment";
import { PaymentPanel } from "./payment-status";
import { HelpGroup, HelpRow } from "./help-row";
import { DeliveryProof, proofNeededLine, type ProofState, type ProofStatus } from "./delivery-proof";
import type { RoadRoute } from "@/components/shop/tracking/road-route";
import type { DeliveryMapDemo } from "./delivery-map";

/** The round Call button on the customer card: 48 px, so a thumb finds them. */
const ICON_BTN = "flex h-12 w-12 shrink-0 items-center justify-center rounded-full select-none focus-visible:outline-2 focus-visible:outline-offset-2";

export type CompletedDelivery = { assignment: RiderAssignment; result: Extract<OtpResult, { ok: true }> };
export type CodeFail = { reason: string; code?: OtpFailCode; attempts_left?: number; locked?: boolean; new_code_needed?: boolean; retry_in_seconds?: number };
/**
 * Development preview only (`/dev-preview/rider`): a fixed answer for the delivery-code state and for the last
 * check, so the OTP step can be drawn in each of its states without a real delivery. With it nothing is sent.
 */
export type ActiveDeliveryDemo = { code?: RiderDeliveryCodeState | null; fail?: CodeFail | null; otp?: string; cash?: boolean; verifying?: boolean; /** Draw the "No connection" answer of a verify that never reached the server. */ noConnection?: boolean;
  /** The delivery map's state (no key, refused, loading, or the labelled empty canvas): localhost cannot draw Google tiles. */ map?: DeliveryMapDemo;
  /** A road-route answer for the "km · min" line; the preview never calls Google. */ route?: RoadRoute;
  /** The photo step drawn from a fixed answer (0074); without it the preview has no photo step. */ proof?: ProofState };

/** The state with the 0063 fields filled in: before 0063 a code has 4 digits and the newer fields are neutral. */
type CodeState = RiderDeliveryCodeState & { code_length: number; new_code_needed: boolean; total_attempts_left: number; wrong_limit_seconds: number };
function normalise(raw: RiderDeliveryCodeState): CodeState {
  const len = raw.code_length === 6 || raw.code_length === 4 ? raw.code_length : 4;
  return {
    ...raw,
    code_length: len,
    new_code_needed: Boolean(raw.new_code_needed),
    total_attempts_left: typeof raw.total_attempts_left === "number" ? raw.total_attempts_left : raw.attempts_left,
    wrong_limit_seconds: typeof raw.wrong_limit_seconds === "number" ? Math.max(0, raw.wrong_limit_seconds) : 0,
  };
}

/** "+91 ••••• •••10": only the last two digits the server gives out. */
export const maskedPhone = (tail: string) => `+91 ••••• •••${tail}`;
/** 42 → "0:42", 95 → "1:35". */
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;
const supportHref = `tel:+${site.supportPhone.replace(/\D/g, "")}`;

/**
 * What the database recorded about this delivery's code: how the SMS went, the tries left and the resend
 * allowance. Read straight from `rider_delivery_otp_state` (the rider's own assignment only), every few
 * seconds while an SMS is on its way and more slowly after. `state` stays null on a database without 0059.
 * The code itself is never part of it.
 */
function useDeliveryCodeState(assignmentId: string, fixed?: RiderDeliveryCodeState | null) {
  const demo = fixed !== undefined;
  const [got, setGot] = React.useState<{ state: CodeState; at: number } | null>(() => (fixed ? { state: normalise(fixed), at: Date.now() } : null));
  const [loaded, setLoaded] = React.useState(demo);
  const [unsupported, setUnsupported] = React.useState(demo && !fixed);
  const refresh = React.useCallback(async () => {
    if (demo) return;
    try {
      const { data, error } = await createClient().rpc("rider_delivery_otp_state" as never, { p_assignment_id: assignmentId } as never);
      if (error) { if (error.code === "PGRST202" || error.code === "42883") setUnsupported(true); }
      else if (data) setGot({ state: normalise(data as unknown as RiderDeliveryCodeState), at: Date.now() });
    } catch { /* offline: the last answer stays on screen */ }
    finally { setLoaded(true); }
  }, [assignmentId, demo]);
  const sms = got?.state.sms.status ?? null;
  // Quick while something is about to change (the arrival being recorded, an SMS on its way), slow otherwise.
  const settling = !got || sms === "pending" || sms === "queued" || (got.state.applies && !got.state.arrived);
  React.useEffect(() => {
    if (unsupported || demo) return;
    const first = setTimeout(() => void refresh(), 0);
    const id = setInterval(() => { if (document.visibilityState === "visible" && navigator.onLine) void refresh(); }, settling ? 3000 : 12000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [refresh, settling, unsupported, demo]);
  const put = React.useCallback((state: RiderDeliveryCodeState) => setGot({ state: normalise(state), at: Date.now() }), []);
  return { state: got?.state ?? null, at: got?.at ?? 0, loaded, unsupported, refresh, put, demo };
}
type CodeHook = ReturnType<typeof useDeliveryCodeState>;

type Tone = "ok" | "busy" | "bad" | "plain";
/** One line on how the OTP reached the customer, and at most one short hint. "Sent" only when the SMS panel accepted it. */
function useSendLine(s: CodeState | null, smsOff: boolean, loaded: boolean, notSent = false): { tone: Tone; line: string | null; hint: string | null } {
  const { t } = useT();
  const raw = s?.sms.status ?? null;
  // The request this phone just made already answered that the SMS did not go: no minute of "Sending…" first.
  const sms = notSent && (raw === "pending" || raw === "queued") ? "failed" : raw;
  const app = t("otp.hintApp");
  const hasCode = s?.customer_has_code ? t("otp.hintCustomerHas") : null;
  // No answer from the server (a database without 0059, or offline from the start): the order screen is the way.
  if (!s) return { tone: "plain", line: null, hint: loaded ? app : null };
  // SMS not switched on: not a fault on this delivery. The customer reads the code in their own order screen.
  if (smsOff || sms === "unavailable") return { tone: "plain", line: null, hint: hasCode ?? app };
  if (sms === "no_recipient") return { tone: "bad", line: t("otp.notSentNoMobile"), hint: hasCode ?? app };
  if (sms === "pending" || sms === "queued") return { tone: "busy", line: t("otp.sending"), hint: hasCode };
  if (sms === "sent") return { tone: "ok", line: s.sms.phone_tail ? t("otp.sentTo", { phone: maskedPhone(s.sms.phone_tail) }) : t("otp.sent"), hint: !s.sms.live && !s.customer_has_code ? t("otp.hintSentOld") : hasCode };
  if (sms === "failed") return { tone: "bad", line: t("otp.notSentFailed"), hint: hasCode ?? app };
  return { tone: "plain", line: null, hint: hasCode ?? app };
}

function SendLine({ tone, line, hint }: { tone: Tone; line: string | null; hint: string | null }) {
  if (!line && !hint) return null;
  const Icon = tone === "ok" ? CircleCheck : tone === "busy" ? LoaderCircle : tone === "bad" ? MessageSquareX : null;
  return (
    <div className="mt-3">
      {line ? (
        <p className={cn("flex items-center gap-2 text-[15px] font-semibold leading-snug", tone === "ok" ? "text-success" : tone === "busy" ? "text-info" : tone === "bad" ? "text-warning" : "text-ink-2")}>
          {Icon ? <Icon className={cn("h-5 w-5 shrink-0", tone === "busy" && "motion-safe:animate-spin")} aria-hidden /> : null}
          <span className="min-w-0">{line}</span>
        </p>
      ) : null}
      {hint ? <p className={cn("text-[14px] leading-snug text-ink-3", line && "mt-0.5 pl-7")}>{hint}</p> : null}
    </div>
  );
}

const RESEND_REFUSALS: Record<string, TKey> = { OTP_RESEND_LIMIT: "otp.resendNone", OTP_SEND_IN_PROGRESS: "otp.inProgress", OTP_SMS_UNAVAILABLE: "otp.notSentOff", OTP_LOCKED: "otp.locked", OTP_NOT_ARRIVED: "otp.notReached" };

/**
 * Asking for a new SMS. The server decides (assignee, at the customer, cooldown, cap, not locked) and withdraws
 * the earlier SMS code; the countdown here only draws its `retry_in_seconds`.
 */
function useResend(a: RiderAssignment, code: CodeHook, online: boolean, onSent: () => void) {
  const { t } = useT();
  const now = useNow();
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const [note, setNote] = React.useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [smsOff, setSmsOff] = React.useState(false);
  const [waitUntil, setWaitUntil] = React.useState(0);
  const s = code.state;
  const sms = s?.sms.status ?? null;
  const sending = sms === "pending" || sms === "queued";
  const noSms = smsOff || sms === "unavailable" || sms === "no_recipient";
  const clockNow = now || code.at;
  const fromState = s ? Math.max(0, s.resend.retry_in_seconds - Math.max(0, Math.floor((clockNow - code.at) / 1000))) : 0;
  const fromRefusal = waitUntil ? Math.max(0, Math.ceil((waitUntil - (now || waitUntil)) / 1000)) : 0;
  const wait = Math.max(fromState, fromRefusal);
  /** Whether a new SMS can be asked for at all (SMS set up, a mobile on the order, arrival recorded, not locked). */
  const canAsk = Boolean(s) && !noSms && !s!.locked && s!.arrived;
  const left = s?.resend.left ?? 0;
  const firstSend = sms === null;
  const allowed = canAsk && (left > 0 || firstSend);

  const resend = async () => {
    if (busyRef.current || !online || code.demo || !allowed || wait > 0 || sending) return;
    busyRef.current = true; setBusy(true); setNote(null);
    try {
      const r = await resendDeliveryCodeAction(a.id);
      if (r.ok) {
        if (r.data.state) code.put(r.data.state); else void code.refresh();
        const tail = r.data.state?.sms.phone_tail;
        if (r.data.outcome === "sent") { setNote({ tone: "ok", text: tail ? t("otp.resendSent", { phone: maskedPhone(tail) }) : t("otp.resendSentPlain") }); onSent(); }
        else if (r.data.outcome === "held") onSent();
        else setNote({ tone: "bad", text: r.data.outcome === "unavailable" ? t("otp.notSentOff") : t("otp.resendFailed") });
      } else {
        const refusal = "code" in r ? r.code : null;
        if (refusal === "OTP_SMS_UNAVAILABLE") setSmsOff(true);
        const secs = "retry_in_seconds" in r && typeof r.retry_in_seconds === "number" ? r.retry_in_seconds : null;
        if (refusal === "OTP_RESEND_WAIT" && secs != null) { setWaitUntil(Date.now() + secs * 1000); setNote({ tone: "bad", text: t("otp.resendWait", { time: clock(secs) }) }); }
        else setNote({ tone: "bad", text: refusal && RESEND_REFUSALS[refusal] ? t(RESEND_REFUSALS[refusal]) : r.error });
        void code.refresh();
      }
    } catch { setNote({ tone: "bad", text: t("otp.noConnection") }); }
    finally { busyRef.current = false; setBusy(false); }
  };
  return { sms, sending, noSms, smsOff, wait, canAsk, allowed, left, firstSend, busy, note, resend };
}
type ResendHook = ReturnType<typeof useResend>;

/** Resend with its countdown and the allowance left. Disabled while counting, sending, or with none left. */
function ResendButton({ send, online, disabled }: { send: ResendHook; online: boolean; disabled?: boolean }) {
  const { t } = useT();
  if (!send.canAsk) return <p className="text-[14px] text-ink-3">{t("otp.resendNoSms")}</p>;
  if (!send.allowed) return <p className="text-[14px] text-ink-3">{t("otp.resendNone")}</p>;
  const label = send.busy ? t("otp.resending") : send.sending ? t("otp.sending") : send.wait > 0 ? t("otp.resendIn", { time: clock(send.wait) }) : send.firstSend ? t("otp.sendSms") : t("otp.resend");
  return (
    <div>
      <Button type="button" variant="outline" fullWidth className="min-h-12 rounded-2xl text-[16px]" loading={send.busy}
        disabled={disabled || send.busy || send.sending || send.wait > 0 || !online} onClick={send.resend}>
        {!send.busy ? <RotateCw className="h-5 w-5" aria-hidden /> : null}<span className="tabular">{label}</span>
      </Button>
      {!send.firstSend ? <p className="mt-1 text-center text-[13px] text-ink-3">{send.left === 1 ? t("otp.resendOne") : t("otp.resendsLeft", { n: send.left })}</p> : null}
    </div>
  );
}

function SupportLink({ className }: { className?: string }) {
  const { t } = useT();
  return (
    <a href={supportHref} className={cn("flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-card px-3 text-[16px] font-bold text-ink shadow-sm ring-1 ring-line active:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600", className)}>
      <Phone className="h-5 w-5 text-brand-700" aria-hidden />{t("otp.callSupport")}
    </a>
  );
}

type Notice = { tone: "danger" | "warning"; text: string; action?: "support" | "resend" };

/**
 * The last step: collect the money (Cash on Delivery), type the customer's OTP into one field, verify.
 * The server completes the delivery atomically and idempotently; this screen only reports its answer.
 */
export function DeliveryOtpStep({ a, verifying, setVerifying, onNotYet, onCompleted, onRecheck, extra, demo }: { a: RiderAssignment; verifying: boolean; setVerifying: (v: boolean) => void; onNotYet: () => void; onCompleted: (c: CompletedDelivery) => void;
  /** Re-reads this delivery from the server: used by "Check again" on an online payment that is not confirmed. */ onRecheck?: () => void | Promise<unknown>;
  /** More rows for the help group under the code (the "can't complete this delivery" report). */ extra?: React.ReactNode; demo?: ActiveDeliveryDemo }) {
  const { t, lang } = useT();
  const now = useNow();
  const online = useNetworkOnline();
  const c = customerOf(a);
  // The photo of the delivered order (0074). Until the server answers nothing is blocked here: the server's
  // own gate (PROOF_REQUIRED, no code try used) is the rule. `proofAsk` marks the photo card after a refusal.
  const [proof, setProof] = React.useState<ProofStatus>({ known: false, required: false, done: false });
  const [proofAsk, setProofAsk] = React.useState(false);
  const proofOn = (!demo || Boolean(demo.proof)) && !proof.off;
  const proofBlocks = proofOn && proof.known && proof.required && !proof.done;
  const upi = useUpiDetails();
  const code = useDeliveryCodeState(a.id, demo ? demo.code ?? null : undefined);
  const s = code.state;
  // Digits asked for: the server's own length; 4 before 0063 (or before 0059); 6 while the first answer is still out.
  const len = s ? s.code_length : code.unsupported ? 4 : 6;

  const [otp, setOtp] = React.useState(() => (demo?.otp ?? "").replace(/\D/g, "").slice(0, 6));
  const [fail, setFail] = React.useState<CodeFail | null>(demo?.fail ?? null);
  const [failedValue, setFailedValue] = React.useState<string | null>(demo?.fail ? demo.otp ?? "" : null);
  const [error, setError] = React.useState<string | null>(() => (demo?.noConnection ? t("otp.noConnection") : null));
  const [cash, setCash] = React.useState(Boolean(demo?.cash));
  const [mode, setMode] = React.useState<"cash" | "upi">("cash");
  const [limitUntil, setLimitUntil] = React.useState(() => (demo?.fail?.retry_in_seconds ? Date.now() + demo.fail.retry_in_seconds * 1000 : 0));
  const [sheet, setSheet] = React.useState(false);
  const inFlight = React.useRef(false);
  // The money, from the server's own payment state (src/lib/rider-payment.ts). Collection controls exist for
  // cash on delivery only. A PAYMENT_PENDING refusal is the server speaking, so it outranks an older reading.
  const read = riderPayment(a);
  const pay: RiderPayment = fail?.code === "PAYMENT_PENDING" && read.kind !== "cod_due" && !read.blocked ? { ...read, kind: "online_pending", blocked: true } : read;
  const cod = pay.kind === "cod_due";
  const recheck = onRecheck && !demo ? async () => { await onRecheck(); setFail((f) => (f?.code === "PAYMENT_PENDING" ? null : f)); setFailedValue(null); } : undefined;
  const inputRef = React.useRef<HTMLInputElement>(null);
  const cashRef = React.useRef<HTMLInputElement>(null);
  const groupRef = React.useRef<HTMLDivElement>(null);
  const byUpi = Boolean(upi) && mode === "upi";
  const busy = verifying || Boolean(demo?.verifying);
  const value = otp.slice(0, len);

  // The server holds no arrival for this delivery (the tap was made on an older build, or its record was lost):
  // the OTP can only be asked for once the server knows, so the arrival is sent again here. Not on the first
  // answer (the tap's own request may still be on its way), then at most once per answer from the server, and
  // never two at a time, for as long as it still says "not arrived".
  const missing = React.useRef(0);
  const arriving = React.useRef(false);
  const { refresh: refreshCode } = code;
  React.useEffect(() => {
    if (demo || !s || s.arrived || !s.applies || !online) return;
    missing.current += 1;
    if (missing.current < 2 || arriving.current) return;
    arriving.current = true;
    void riderArrivedAction(a.id).then((r) => (r.ok ? refreshCode() : undefined), () => undefined).finally(() => { arriving.current = false; });
  }, [s, online, a.id, refreshCode, demo]);

  // Waiting after too many wrong OTPs: the server's figure, counted down here for display only.
  const stateLimit = s && s.wrong_limit_seconds > 0 ? code.at + s.wrong_limit_seconds * 1000 : 0;
  const until = Math.max(limitUntil, stateLimit);
  const limitLeft = until ? Math.max(0, Math.ceil((until - (now || code.at || until)) / 1000)) : 0;
  const locked = Boolean(fail?.locked) || fail?.code === "OTP_LOCKED" || Boolean(s?.locked);
  const send = useResend(a, code, online, () => { setFail(null); setFailedValue(null); setError(null); setOtp(""); });
  const [notSent, setNotSent] = React.useState(false);
  const line = useSendLine(s, send.smsOff, code.loaded, notSent);

  // 0077: the OTP is asked for by the rider's "Complete order" tap, after the money. Until the database holds a
  // request for this delivery (or the customer already has the OTP open) the boxes are not offered, only that
  // button. A database that still asks on arrival has a request from the start, so nothing changes there; with
  // no answer from the server at all the boxes stay, as before.
  const [asked, setAsked] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const askingRef = React.useRef(false);
  const phase: "loading" | "ask" | "code" = asked ? "code" : !code.loaded ? "loading" : !s || code.unsupported ? "code" : s.sms.status !== null || !s.applies ? "code" : "ask";

  const verify = async (digits: string) => {
    if (inFlight.current || demo) return;
    if (digits.length !== len || (cod && !cash) || pay.blocked || locked || limitLeft > 0) return;
    if (proofBlocks) { setProofAsk(true); return; }
    // Nothing is kept to send later: without a connection the code is simply not checked.
    if (!navigator.onLine) { setError(t("otp.noConnection")); return; }
    inFlight.current = true; setVerifying(true); setError(null);
    let reselect = false;
    try {
      const r = await verifyOtpAction(a.id, digits, cod && cash && !byUpi, cod && cash && byUpi);
      // Not an OTP answer at all (the delivery is not this rider's any more, or the server failed): the reason
      // is shown and the delivery is read again, so one that is gone does not stay on screen.
      if (!r.ok) { setError(r.error); void onRecheck?.(); return; }
      if (!r.data.ok) {
        const f = r.data;
        setFail(f); setFailedValue(digits);
        if (f.code === "OTP_RATE_LIMITED" && f.retry_in_seconds) setLimitUntil(Date.now() + f.retry_in_seconds * 1000);
        if (f.code === "PROOF_REQUIRED") { setProofAsk(true); setFailedValue(null); }
        else if (f.code === "CASH_NOT_CONFIRMED") { setCash(false); setTimeout(() => cashRef.current?.focus(), 0); }
        else if (f.code === "OTP_EXPIRED" || f.code === "OTP_NOT_ISSUED" || f.new_code_needed) setOtp("");
        else if (f.code === "OTP_INCORRECT") reselect = true;
        void code.refresh();
        if ("vibrate" in navigator) navigator.vibrate?.([80, 40, 80]);
        return;
      }
      setFail(null);
      onCompleted({ assignment: a, result: r.data });
    } catch { setError(t("otp.noConnection")); }
    finally {
      inFlight.current = false; setVerifying(false);
      // Wrong OTP: the digits stay, selected, so the next ones typed replace them.
      if (reselect) setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 0);
    }
  };
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (phase === "code") void verify(value); };

  /** "Send OTP": the money is in, so the OTP is asked for now. The server decides and answers. */
  const askCode = async () => {
    if (askingRef.current || busy || phase !== "ask") return;
    if ((cod && !cash) || pay.blocked || locked) return;
    if (proofBlocks) { setProofAsk(true); return; }
    if (demo) { setAsked(true); return; }
    if (!navigator.onLine) { setError(t("otp.noConnection")); return; }
    askingRef.current = true; setAsking(true); setError(null);
    try {
      const r = await requestDeliveryCodeAction(a.id, cod && cash && !byUpi, cod && cash && byUpi);
      if (r.ok) {
        setFail(null); setAsked(true); setNotSent(r.data.not_sent === true);
        if (r.data.state) code.put(r.data.state); else void code.refresh();
        setTimeout(() => inputRef.current?.focus(), 60);
      } else if ("code" in r) {
        if (r.code === "INVALID_STATE") { setError(r.error); void onRecheck?.(); }
        else {
          setFail({ reason: r.error, code: r.code });
          if (r.code === "PROOF_REQUIRED") setProofAsk(true);
          else if (r.code === "CASH_NOT_CONFIRMED") { setCash(false); setTimeout(() => cashRef.current?.focus(), 0); }
        }
        if ("vibrate" in navigator) navigator.vibrate?.([80, 40, 80]);
      } else { setError(r.error); void onRecheck?.(); }
    } catch { setError(t("otp.noConnection")); }
    finally { askingRef.current = false; setAsking(false); }
  };

  /** Takes typed, pasted or autofilled text; keeps the first `len` digits ("OTP is 123 456" → "123456"). */
  const accept = (raw: string, auto: boolean) => {
    if (busy) return;
    const digits = raw.replace(/\D/g, "").slice(0, len);
    setOtp(digits); setError(null);
    if (fail?.code === "CASH_NOT_CONFIRMED") setFail(null);
    // A whole code arriving at once (paste, SMS autofill) is checked straight away, but only once the money is
    // confirmed, and never the same code the server has just refused.
    if (digits.length === len && (auto || digits.length > value.length) && (!cod || cash) && !pay.blocked && digits !== failedValue) void verify(digits);
  };
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const pasted = e.clipboardData.getData("text");
    const pastedDigits = pasted.replace(/\D/g, "");
    // A pasted whole code replaces what is there; a few digits go in at the cursor.
    const next = pastedDigits.length >= len ? pastedDigits : value.slice(0, el.selectionStart ?? value.length) + pastedDigits + value.slice(el.selectionEnd ?? value.length);
    accept(next, pastedDigits.length >= len);
  };
  // `maxLength` cuts inserted text before it reaches onChange ("123 456" would lose its last digit), so text
  // inserted in one go by a keyboard suggestion or autofill is cleaned here first.
  const acceptRef = React.useRef(accept);
  React.useEffect(() => { acceptRef.current = accept; });
  React.useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const onBefore = (e: InputEvent) => {
      if (e.inputType === "insertFromPaste" || !e.cancelable) return; // paste: handled by onPaste
      const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
      if (text.length < 2) return;
      e.preventDefault();
      const cur = el.value;
      const digits = text.replace(/\D/g, "");
      const next = digits.length >= len ? digits : cur.slice(0, el.selectionStart ?? cur.length) + digits + cur.slice(el.selectionEnd ?? cur.length);
      acceptRef.current(next, digits.length >= len);
    };
    el.addEventListener("beforeinput", onBefore);
    return () => el.removeEventListener("beforeinput", onBefore);
  }, [len]);

  // With the keyboard open, keep the field and the button in view together.
  const keepInView = () => setTimeout(() => groupRef.current?.scrollIntoView({ block: "nearest" }), 300);

  const notice: Notice | null = locked ? { tone: "danger", text: t("otp.locked"), action: "support" }
    : error ? { tone: "danger", text: error }
    : !online ? { tone: "warning", text: t("otp.offline") }
    : limitLeft > 0 ? { tone: "warning", text: t("otp.rateLimited", { time: clock(limitLeft) }) }
    : fail?.code === "PAYMENT_PENDING" ? null // said by the payment panel above, with Call and Check again
    : fail?.code === "CASH_NOT_CONFIRMED" ? { tone: "warning", text: t("otp.cashNotConfirmed") }
    : fail?.code === "PROOF_REQUIRED" ? (proofBlocks || !proof.known ? { tone: "warning", text: proofNeededLine(lang) } : null)
    : fail?.code === "OTP_EXPIRED" ? { tone: "warning", text: t("otp.expired"), action: "resend" }
    : fail?.new_code_needed || (s?.new_code_needed && fail?.code !== "OTP_INCORRECT") ? { tone: "warning", text: t("otp.usedUp"), action: "resend" }
    : fail?.code === "OTP_NOT_ISSUED" ? { tone: "warning", text: t("otp.notIssued"), action: "resend" }
    : fail?.code === "OTP_INCORRECT" ? { tone: "danger", text: typeof fail.attempts_left === "number" ? (fail.attempts_left === 1 ? t("otp.incorrectOne") : t("otp.incorrect", { n: fail.attempts_left })) : t("otp.incorrectPlain") }
    : fail && fail.code !== "OTP_RATE_LIMITED" ? { tone: "danger", text: fail.reason }
    : null;
  const invalid = fail?.code === "OTP_INCORRECT" && !fail.new_code_needed && value.length > 0 && value === failedValue;
  const ready = value.length === len && (!cod || cash) && !pay.blocked && !proofBlocks && !locked && online && limitLeft === 0;
  const waitingFor = busy || locked || !online || limitLeft > 0 || notice?.action ? null : cod && !cash ? t("otp.tickCashFirst") : proofBlocks ? proofNeededLine(lang) : value.length !== len ? t("otp.enterAll", { n: len }) : null;
  const canAsk = (!cod || cash) && !pay.blocked && !proofBlocks && !locked && online;
  const askWaitingFor = locked || !online ? null : cod && !cash ? t("otp.tickPaymentFirst") : proofBlocks ? proofNeededLine(lang) : null;
  const fieldId = `otp-${a.id}`;

  const [showQr, setShowQr] = React.useState(false);
  const pick = (m: "cash" | "upi") => {
    if (busy) return;
    const on = !(cash && mode === m);
    setMode(m); setCash(on);
    if (fail?.code === "CASH_NOT_CONFIRMED") setFail(null);
    if (on && phase === "code") setTimeout(() => inputRef.current?.focus(), 0);
  };
  /* Parts of this step, in the order the rider does them: (1) money, cash on delivery only → (2) photo of the
     delivered order (when the database has the photo step) → (3) the customer's code → Complete delivery. */
  const PROOF_PARTS: number = proofOn ? 1 : 0;
  const codeNo = (cod ? 1 : 0) + PROOF_PARTS + 1;
  const numbered = cod || PROOF_PARTS > 0;
  // `tick: false` keeps the number when done (it only turns green): the money tiles carry their own tick, and
  // the owner did not want two ticks side by side (24 Dec 2026).
  const stepNo = (n: number, done: boolean, tick = true) => (
    <span aria-hidden className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[14px] font-extrabold", done ? "bg-success text-white" : "bg-brand-600 text-white")}>{done && tick ? <Check className="h-4 w-4" /> : n}</span>
  );

  return (
    <form onSubmit={submit} noValidate>
      {/* Who: the customer and the order, and one tap to call them from the door. */}
      <div className="flex items-center gap-2.5 rounded-[20px] bg-surface-2 p-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card text-brand-700 shadow-sm" aria-hidden><UserRound className="h-5.5 w-5.5" /></span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-[18px] font-extrabold leading-tight text-ink">{c.name}</p>
          <p className="truncate text-[13px] font-semibold text-ink-3">{t("req.order", { number: a.order.order_number })}</p>
        </div>
        {/* Call is always here (owner, 24 Dec 2026): greyed without a number, never hidden. A map icon beside it was tried and removed the same day. */}
        {c.phone ? <a href={`tel:${c.phone}`} aria-label={t("action.callCustomer")} title={t("action.callCustomer")} className={cn(ICON_BTN, "bg-success text-white active:opacity-90 focus-visible:outline-success")}><Phone className="h-5.5 w-5.5" aria-hidden /></a>
          : <span role="img" aria-label={t("action.noNumber")} title={t("action.noNumber")} className={cn(ICON_BTN, "bg-card text-ink-4")}><PhoneOff className="h-5.5 w-5.5" aria-hidden /></span>}
      </div>

      {/* 1 · Money (cash on delivery only): one tap on how it was paid is the confirmation. */}
      {cod ? (
        <section aria-labelledby={`${fieldId}-collect`} className="mt-4">
          <div className="flex items-center gap-2.5">
            {stepNo(1, cash, false)}
            <p id={`${fieldId}-collect`} className="text-[17px] font-extrabold text-ink"><span className="tabular">{t("otp.collect", { amount: formatINR(a.cod_amount) })}</span></p>
          </div>
          <div className={cn("mt-2.5 grid gap-2", upi ? "grid-cols-2" : "grid-cols-1")} role="radiogroup" aria-label={t("otp.howPaying")}>
            {(upi ? (["cash", "upi"] as const) : (["cash"] as const)).map((m) => {
              const on = cash && mode === m;
              return (
                <button key={m} ref={m === "cash" ? (cashRef as unknown as React.Ref<HTMLButtonElement>) : undefined} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => pick(m)}
                  className={cn("flex min-h-[64px] items-center gap-2.5 rounded-2xl border-2 px-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600",
                    on ? "border-success bg-success-50" : fail?.code === "CASH_NOT_CONFIRMED" ? "border-danger bg-card" : "border-line bg-card")}>
                  <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2", on ? "border-success bg-success text-white" : "border-line-2")} aria-hidden>{on ? <Check className="h-4 w-4" /> : null}</span>
                  <span className="min-w-0 text-[15px] font-bold leading-tight text-ink">{m === "cash" ? t("otp.gotCash") : t("otp.gotUpi")}<span className="block text-[13px] font-semibold tabular text-ink-3">{formatINR(a.cod_amount)}</span></span>
                </button>
              );
            })}
          </div>
          {upi ? (
            <button type="button" onClick={() => setShowQr((v) => !v)} className="mt-1.5 min-h-10 text-[14px] font-bold text-brand-700 underline underline-offset-4">{showQr ? t("otp.hideQr") : t("otp.showQr")}</button>
          ) : null}
          {showQr && upi ? <div className="mt-1 rounded-2xl bg-card p-3 ring-1 ring-line"><UpiQr upi={upi} amount={Number(a.cod_amount)} note={a.order.order_number} /></div> : null}
        </section>
      ) : (
        <PaymentPanel pay={pay} onRecheck={recheck} support={<SupportLink />} className="mt-4" />
      )}

      {/* 2 · The photo of the delivered order (part 1 on a prepaid order). Draws nothing before migration 0074. */}
      {!demo || demo.proof ? (
        <DeliveryProof assignmentId={a.id} online={online} disabled={busy} className="mt-5" attention={proofAsk && proofBlocks} preview={demo?.proof}
          heading={(done) => stepNo(cod ? 2 : 1, done)}
          onStatus={(st) => { setProof(st); if (st.done || !st.required) { setProofAsk(false); setFail((f) => (f?.code === "PROOF_REQUIRED" ? null : f)); } }} />
      ) : null}

      {/* 3 · The customer's code, in boxes. One real field sits over them, so paste and SMS autofill work.
          Not offered while an online payment is unconfirmed: the server would refuse the code anyway. */}
      {pay.blocked ? (
        <p className="mt-4 flex items-center gap-3 rounded-[20px] bg-surface-2 px-3.5 py-3.5 text-[15px] font-semibold leading-snug text-ink-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card text-ink-3 shadow-sm" aria-hidden><Lock className="h-[18px] w-[18px]" /></span>
          {t("pay.codeLocked")}
        </p>
      ) : phase === "loading" ? (
        <div className="mt-5 h-14 animate-pulse rounded-2xl bg-surface-2" aria-hidden />
      ) : phase === "ask" ? (
      /* The money is ticked (or already paid): one button. Its tap sends the OTP to the customer. */
      <section className="mt-5">
        <div id={`${fieldId}-msg`}>
          {notice ? <Alert tone={notice.tone} icon={<CircleAlert className="h-4.5 w-4.5" />} className="mb-3 rounded-2xl text-[15px] font-semibold leading-snug">{notice.text}{notice.action === "support" ? <SupportLink className="mt-2" /> : null}</Alert> : null}
        </div>
        <Button type="button" size="lg" fullWidth loading={asking} disabled={!canAsk || asking || busy} onClick={() => void askCode()}
          className={cn("h-14 rounded-2xl text-[18px] font-bold", canAsk || asking ? "bg-success shadow-[0_10px_24px_-12px_var(--color-success)] hover:bg-success/90" : "bg-surface-2 text-[16px] text-ink-2 disabled:opacity-100")}>
          {asking ? t("otp.requesting") : askWaitingFor ? askWaitingFor : <><ShieldCheck className="h-6 w-6" aria-hidden /> {t("otp.getOtp")}</>}
        </Button>
        {canAsk && !asking ? <p className="mt-2 text-center text-[14px] leading-snug text-ink-3">{t("otp.getOtpHint")}</p> : null}
      </section>
      ) : (
      <section ref={groupRef} className="mt-5 scroll-mb-4">
        <div className="flex items-center gap-2.5">
          {numbered ? stepNo(codeNo, false) : null}
          <label htmlFor={fieldId} className="text-[17px] font-extrabold text-ink">{t("otp.askCode", { n: len })}</label>
        </div>
        <div aria-live="polite"><SendLine {...line} /></div>
        <div className={cn("relative mt-3", locked && "opacity-50")}>
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${len}, minmax(0, 1fr))` }} aria-hidden>
            {Array.from({ length: len }, (_, i) => {
              const ch = value[i];
              const active = i === Math.min(value.length, len - 1);
              return (
                <span key={i} className={cn("flex h-[60px] items-center justify-center rounded-2xl border-2 bg-card font-display text-[26px] font-extrabold tabular text-ink transition-colors",
                  invalid ? "border-danger bg-danger-50" : ch ? "border-brand-600" : active ? "border-brand-400 bg-brand-50/40" : "border-line-2")}>{ch ?? ""}</span>
              );
            })}
          </div>
          <input ref={inputRef} id={fieldId} name="otp" value={value}
            onChange={(e) => accept(e.target.value, e.target.value.replace(/\D/g, "").length - value.length >= 2)}
            onPaste={onPaste} onFocus={keepInView}
            type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" enterKeyHint="done" maxLength={len}
            spellCheck={false} autoCorrect="off" autoCapitalize="off"
            aria-invalid={invalid || undefined} aria-describedby={`${fieldId}-msg`}
            readOnly={busy} disabled={locked} autoFocus={!cod && !demo}
            className="absolute inset-0 h-full w-full cursor-text rounded-2xl text-base opacity-0 caret-transparent" />
        </div>

        {/* Alert is a live region itself (role alert / status), so a new or changed message is read out. */}
        <div id={`${fieldId}-msg`}>
          {notice ? (
            <Alert tone={notice.tone} icon={<CircleAlert className="h-4.5 w-4.5" />} className="mt-2.5 rounded-2xl text-[15px] font-semibold leading-snug">
              {notice.text}
              {notice.action === "support" ? <SupportLink className="mt-2" /> : null}
              {notice.action === "resend" ? <div className="mt-2"><ResendButton send={send} online={online} disabled={busy} /></div> : null}
            </Alert>
          ) : null}
        </div>

        {/* One button that says what is still missing, then turns green when everything is in. */}
        <Button type="submit" size="lg" fullWidth loading={busy} disabled={!ready || busy}
          className={cn("mt-4 h-14 rounded-2xl text-[18px] font-bold", ready || busy ? "bg-success shadow-[0_10px_24px_-12px_var(--color-success)] hover:bg-success/90" : "bg-surface-2 text-[16px] text-ink-2 disabled:opacity-100")}>
          {busy ? t("otp.verifying") : waitingFor && !ready ? waitingFor : <><Check className="h-6 w-6" aria-hidden /> {t("otp.complete")}</>}
        </Button>
      </section>
      )}

      <HelpGroup title={t("otp.help")} className="mt-6">
        {!locked && !pay.blocked && phase === "code" ? <HelpRow icon={MessageSquareWarning} tone="brand" onClick={() => setSheet(true)}>{t("otp.didntGet")}</HelpRow> : null}
        <HelpRow icon={Undo2} onClick={onNotYet} disabled={busy}>{t("step.notAtCustomer")}</HelpRow>
        {extra}
      </HelpGroup>

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title={t("otp.sheetTitle")} description={t("req.order", { number: a.order.order_number })}>
        <div aria-live="polite"><SendLine {...line} hint={null} /></div>
        <div className="mt-3"><ResendButton send={send} online={online} disabled={busy || locked} /></div>
        <div aria-live="polite">
          {send.note ? <p className={cn("mt-2 text-[14px] font-semibold leading-snug", send.note.tone === "ok" ? "text-success" : "text-warning")}>{send.note.text}</p> : null}
        </div>
        <p className="mt-3 text-[14px] leading-snug text-ink-2">{t("otp.alsoInApp")}</p>
        <SupportLink className="mt-3" />
      </BottomSheet>
    </form>
  );
}
