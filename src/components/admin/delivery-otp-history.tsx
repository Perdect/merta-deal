import { StatusPill, type Tone } from "@/components/admin/kit";
import { Fold } from "./orders-sla/panel-parts";
import { getDeliveryOtpHistory, type DeliveryOtpEvent, type DeliveryOtpRead, type DeliveryOtpSummary } from "@/lib/data/delivery-otp";
import { formatDateTime, formatINR, timeAgo } from "@/lib/utils";

/* The delivery OTP record on the admin order panel and page (0063). Plain words for every event the
   server keeps; never a code and never a phone number (the server does not send either). */

const ACTOR: Record<string, string> = { rider: "Rider", customer: "Customer", server: "Server", admin: "Admin", system: "System" };
const ACTOR_TONE: Record<string, Tone> = { rider: "blue", customer: "violet", admin: "amber", server: "neutral", system: "neutral" };

/** "RESEND_COOLDOWN" → "resend cooldown": a refusal code the server gave, in words, when it is not one we know. */
const words = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().replace(/[_-]+/g, " ").toLowerCase() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const tries = (n: number) => `${n} ${n === 1 ? "try" : "tries"}`;

/** `rider_resend_delivery_otp` records these refusals (0063). */
const RESEND_REFUSED: Record<string, string> = {
  OTP_RESEND_LIMIT: "no resends left", OTP_LOCKED: "the OTP is locked",
};
/** `_delivery_otp_withdraw` records `order_<new status>` or `assignment_<new status>` (0063). */
const WITHDRAWN: Record<string, string> = {
  order_cancelled: "the order was cancelled", order_rejected: "the order was rejected", order_ready_for_pickup: "the order went back to the shop",
  order_delivered: "the order was delivered", assignment_failed: "the rider reported a failed attempt", assignment_cancelled: "the rider was taken off the order",
  assignment_expired: "the rider's job ended", assignment_delivered: "the order was delivered",
};

/** Money or a yes from the event's detail, as words: "₹420 cash collected". Nothing when the detail says nothing. */
function collected(v: unknown, what: string) {
  const n = num(v);
  if (n != null) return n > 0 ? `${formatINR(n, { precise: true })} ${what}` : null;
  return v === true ? what : null;
}

/** One event in plain words, with a tone for the ones an operator should notice. */
export function describeOtpEvent(e: DeliveryOtpEvent): { text: string; tone?: Tone } {
  const d = e.detail ?? {};
  const money = () => [collected(d.cash_collected, "cash collected"), collected(d.upi_collected, "paid by UPI at the door")].filter(Boolean).join(", ");
  switch (e.event) {
    case "requested":
      return { text: d.kind === "resend" ? "Rider asked for the OTP to be sent again" : d.kind === "arrival" ? "Rider marked arrival; OTP requested" : d.kind === "complete" ? "Rider confirmed the payment and tapped Complete order; OTP requested" : "OTP requested" };
    case "resend_refused": {
      const code = typeof d.code === "string" ? d.code : null;
      const why = code ? RESEND_REFUSED[code] ?? words(code) : null;
      return { text: `Resend refused${why ? `: ${why}` : ""}`, tone: "amber" };
    }
    case "claimed": return { text: "Server started sending the OTP SMS" };
    case "sms_sent": return { text: "OTP sent by SMS to the customer’s registered mobile", tone: "green" };
    case "sms_failed": {
      const err = typeof d.error === "string" && d.error.trim() ? d.error.trim().slice(0, 140) : null;
      return { text: `SMS could not be sent${err ? ` (${err})` : ""}`, tone: "red" };
    }
    case "sms_unavailable": return { text: "SMS not available, so none was sent. The customer can show the OTP on their order screen", tone: "amber" };
    case "no_recipient": return { text: "No mobile number for the customer, so no SMS was sent", tone: "amber" };
    case "recipient_limited": return { text: "SMS not sent: this number has had too many OTP messages recently", tone: "amber" };
    case "app_code_shown": return { text: "Customer opened the OTP on their order screen" };
    case "verify_wrong": {
      const left = num(d.attempts_left);
      return { text: `Wrong OTP entered${left != null ? `, ${tries(left)} left` : ""}`, tone: "amber" };
    }
    case "verify_expired": return { text: "An expired OTP was entered", tone: "amber" };
    case "verify_not_issued": return { text: "An OTP was entered before one was issued", tone: "amber" };
    case "rate_limited": return { text: "Too many tries in a short time; entry paused", tone: "amber" };
    case "code_spent": return { text: "That OTP used up all its tries; a new one is needed", tone: "amber" };
    case "locked": return { text: "Delivery OTP locked after too many wrong tries; support must complete the delivery", tone: "red" };
    case "payment_pending": return { text: "Correct OTP, but the payment is not confirmed yet, so the delivery was not completed", tone: "amber" };
    case "completed": {
      const which = d.which === "sms" ? " from the SMS" : d.which === "app" ? " shown on the order screen" : "";
      const m = money();
      return { text: `Delivered with the OTP${which}${m ? ` · ${m}` : ""}`, tone: "green" };
    }
    case "support_completed": {
      const reason = typeof d.reason === "string" && d.reason.trim() ? d.reason.trim() : null;
      const m = money();
      return { text: `Completed by support without the OTP${reason ? `: “${reason}”` : ""}${m ? ` · ${m}` : ""}`, tone: "violet" };
    }
    case "withdrawn": {
      const why = typeof d.why === "string" ? WITHDRAWN[d.why] ?? words(d.why) : null;
      return { text: `OTP withdrawn${why ? `: ${why}` : ""}` };
    }
    default: return { text: words(e.event) ?? "Event" };
  }
}

const SMS_WORDS: Record<string, string> = { pending: "SMS sending", queued: "SMS sending", sent: "SMS sent", failed: "SMS failed", unavailable: "SMS not available", no_recipient: "No mobile number for SMS" };

/** The one-line summary under the panel's title. */
export function otpSummaryLine(s: DeliveryOtpSummary | null, count: number) {
  const parts: string[] = [];
  if (s?.locked) parts.push("Locked");
  if (s) parts.push(s.sms_status ? `${SMS_WORDS[s.sms_status] ?? words(s.sms_status)}${s.sms_at ? ` ${timeAgo(s.sms_at)}` : ""}` : "No SMS yet");
  const requests = num(s?.requests); const attempts = num(s?.attempts_total); const left = num(s?.attempts_left_total); const resends = num(s?.resends_left);
  if (requests != null) parts.push(`${requests} ${requests === 1 ? "request" : "requests"}`);
  if (attempts != null) parts.push(`${tries(attempts)} entered`);
  if (left != null) parts.push(`${tries(left)} left`);
  if (resends != null) parts.push(`${resends} ${resends === 1 ? "resend" : "resends"} left`);
  if (!parts.length) parts.push(`${count} recorded ${count === 1 ? "event" : "events"}`);
  return parts.join(" · ");
}

/** What the panel shows for a read. `active`: the order is out for delivery now, so an empty or missing record is worth a line. */
export function DeliveryOtpHistoryView({ read, active, defaultOpen = false }: { read: DeliveryOtpRead; active: boolean; defaultOpen?: boolean }) {
  if (read.state === "not_migrated") return active ? <p className="text-xs text-ink-3">The delivery OTP history appears after the update.</p> : null;
  if (read.state === "error") return <p className="text-xs text-danger" role="status">Couldn&rsquo;t load the delivery OTP history.</p>;
  const { events, summary } = read.history;
  if (!events.length && !active) return null;
  return (
    <Fold id="qv-otp" title="Delivery OTP history" icon="timeline" defaultOpen={defaultOpen} summary={events.length ? otpSummaryLine(summary, events.length) : "Nothing recorded yet"}>
      {summary?.locked ? <p className="mb-2"><StatusPill tone="red">Locked: complete it with Complete without OTP</StatusPill></p> : null}
      {events.length ? (
        <ol className="space-y-2.5">
          {events.map((e, i) => {
            const d = describeOtpEvent(e);
            return (
              <li key={`${e.at}-${i}`} className="flex gap-3 text-sm">
                <span className="w-28 shrink-0 pt-0.5 text-xs tabular text-ink-3" title={timeAgo(e.at)}>{formatDateTime(e.at)}</span>
                <span className="min-w-0 flex-1">
                  <span className="mr-1.5 inline-block align-middle"><StatusPill tone={ACTOR_TONE[e.actor] ?? "neutral"}>{ACTOR[e.actor] ?? words(e.actor) ?? "Unknown"}</StatusPill></span>
                  <span className={d.tone === "red" ? "font-medium text-danger" : "text-ink-2"}>{d.text}</span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : <p className="text-sm text-ink-3">Nothing recorded yet. The OTP is requested when the rider confirms the payment and taps Complete order.</p>}
    </Fold>
  );
}

/** Reads and draws the record for one order. Server component: render it inside a Suspense boundary. */
export async function DeliveryOtpHistory({ orderId, active }: { orderId: string; active: boolean }) {
  const read = await getDeliveryOtpHistory(orderId);
  return <DeliveryOtpHistoryView read={read} active={active} />;
}
