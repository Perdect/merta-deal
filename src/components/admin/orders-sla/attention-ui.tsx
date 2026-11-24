import Link from "next/link";
import { AlertTriangle, CalendarClock, Clock, Info, TimerOff } from "lucide-react";
import { StatusPill, type Tone } from "@/components/admin/kit";
import { STAGE_LABEL, minutesWords, type AttentionReason, type OrderAttention, type OrderSla, type ReasonTone, type SlaSnapshot } from "@/lib/orders/attention";
import { cn, formatDateTime, formatTime, timeAgo } from "@/lib/utils";

const PILL: Record<ReasonTone, Tone> = { red: "red", amber: "amber", blue: "blue", neutral: "neutral" };

/** The reasons an order needs a person, as pills (words, never colour alone). */
export function ReasonPills({ reasons, max = 3, className }: { reasons: AttentionReason[]; max?: number; className?: string }) {
  if (!reasons.length) return null;
  const shown = reasons.slice(0, max);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {shown.map((r) => <StatusPill key={r.kind} tone={PILL[r.tone]}>{r.label}</StatusPill>)}
      {reasons.length > shown.length ? <span className="text-xs text-ink-3">+{reasons.length - shown.length} more</span> : null}
    </span>
  );
}

/** Whether a stored time was today (IST); older times are shown with their date. */
function clock(at: string, now: number) {
  return Math.abs(now - new Date(at).getTime()) > 12 * 3600e3 ? formatDateTime(at) : formatTime(at);
}

/**
 * "What is wrong and what to do", at the top of the order panel. Every line comes from a stored fact:
 * the exception on the order, the UPI claim, the database's stage clock (0062) or the promised time.
 * Renders nothing when the order needs nothing.
 */
export function AttentionNotice({ attention, sla, now }: { attention: OrderAttention; sla: OrderSla | null; now: number }) {
  const main = attention.reasons.filter((r) => r.kind !== "new" && r.kind !== "unpaid");
  if (attention.onHold) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm">
        <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden />
        <p className="min-w-0 text-ink-2"><span className="font-semibold text-ink">Scheduled order.</span> Its slot has not begun, so nothing is due yet and it is not counted as late.</p>
      </div>
    );
  }
  if (!main.length) return null;
  const red = main.some((r) => r.tone === "red");
  return (
    <section aria-label="What needs attention" className={cn("rounded-xl border px-3 py-3", red ? "border-danger/30 bg-danger-50" : "border-warning/40 bg-warning-50")}>
      <ul className="space-y-2.5">
        {main.map((r) => (
          <li key={r.kind} className="flex items-start gap-2.5">
            <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", r.tone === "red" ? "text-danger" : "text-warning")} aria-hidden />
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-ink">{r.label}{r.since ? <span className="font-normal text-ink-3"> · since {clock(r.since, now)}</span> : null}</p>
              <p className="mt-0.5 text-ink-2">{r.why}</p>
            </div>
          </li>
        ))}
      </ul>
      {sla && sla.due_at && sla.target_minutes > 0 ? (
        <p className="mt-2.5 flex items-start gap-1.5 border-t border-ink/10 pt-2 text-xs text-ink-3">
          <Clock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{STAGE_LABEL[sla.stage]} stage began {sla.clock_start ? clock(sla.clock_start, now) : "at an unknown time"} · target {sla.target_minutes} min · was due {clock(sla.due_at, now)}{sla.waiting_on === "customer" ? " · waiting on the customer" : sla.waiting_on === "rider" ? " · waiting on the rider" : ""}</span>
        </p>
      ) : null}
    </section>
  );
}

/**
 * One honest line about the timing checks themselves: not switched on, switched off, not running, or
 * failed. Says nothing while everything is working.
 */
export function TimingStatus({ state, snapshot, message }: { state: "on" | "not_migrated" | "error"; snapshot?: SlaSnapshot; message?: string }) {
  const wrap = "mb-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs";
  if (state === "not_migrated") {
    return <p className={cn(wrap, "border-line bg-surface text-ink-3")}><Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /><span><span className="font-semibold text-ink-2">Order timing is not switched on yet.</span> Lateness here is measured against the promised time only; stage targets, delay alerts and the old-order list start once database migration 0062 is applied.</span></p>;
  }
  if (state === "error") {
    return <p className={cn(wrap, "border-warning/40 bg-warning-50 text-ink-2")}><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-warning" aria-hidden /><span><span className="font-semibold text-ink">Couldn&rsquo;t load order timing.</span> Lateness below is measured against the promised time only until it loads. {message ? <span className="text-ink-3">({message})</span> : null}</span></p>;
  }
  if (!snapshot) return null;
  if (!snapshot.enabled) {
    return <p className={cn(wrap, "border-line bg-surface text-ink-3")}><TimerOff className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /><span><span className="font-semibold text-ink-2">Order timing is switched off.</span> Nothing is marked late, nobody is alerted and nothing is flagged. <Link href="/admin/settings#order-timing" className="font-semibold text-brand-700 hover:underline">Settings</Link></span></p>;
  }
  const now = new Date(snapshot.now).getTime();
  const last = snapshot.last_run_at ? new Date(snapshot.last_run_at).getTime() : null;
  const failedLater = snapshot.last_error_at && (!last || new Date(snapshot.last_error_at).getTime() > last);
  if (failedLater) {
    return <p className={cn(wrap, "border-danger/30 bg-danger-50 text-ink-2")}><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-danger" aria-hidden /><span><span className="font-semibold text-ink">The automatic timing check failed {timeAgo(snapshot.last_error_at)}.</span> Delays below are still worked out live, but alerts and flags are not going out. <span className="text-ink-3">({snapshot.last_error})</span></span></p>;
  }
  if (last == null || now - last > 5 * 60000) {
    return <p className={cn(wrap, "border-warning/40 bg-warning-50 text-ink-2")}><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-warning" aria-hidden /><span><span className="font-semibold text-ink">{last == null ? "The automatic timing check has not run yet." : `The automatic timing check last ran ${minutesWords(Math.round((now - last) / 60000))} ago.`}</span> Delays below are still worked out live, but alerts, customer notices and flags only go out when the every-minute housekeeping job runs.</span></p>;
  }
  return null;
}
