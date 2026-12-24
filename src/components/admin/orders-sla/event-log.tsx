import { Bot, Circle } from "lucide-react";
import { ORDER_STATUS_META, type OrderStatus } from "@/lib/order-status";
import { STAGE_LABEL, type SlaStage } from "@/lib/orders/attention";
import type { SlaEvent } from "@/lib/data/order-sla";
import { cn, formatDateTime } from "@/lib/utils";

type HistoryEntry = { status: OrderStatus; note: string | null; created_at: string; actor_role?: string | null };

const ROLE: Record<string, string> = { customer: "customer", admin: "admin", super_admin: "admin", rider: "rider", store_owner: "store", store_staff: "store" };
const stageWords = (s: string | null) => (s && s in STAGE_LABEL ? STAGE_LABEL[s as SlaStage].toLowerCase() : "its stage");
const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** What one automated decision did, in words, from the row itself. */
function slaLine(e: SlaEvent): { title: string; note?: string } {
  const f = e.facts ?? {};
  switch (e.rule) {
    case "late": return {
      title: `Went past the target in ${stageWords(e.stage)}`,
      note: e.decision === "notified_admins" ? "Admins were notified." : e.decision === "recorded_with_review_alert" ? "Covered by the “needs a decision” alert sent at the same time." : e.decision === "recorded_covered_by_existing_alert" ? "Not announced again: the existing “still waiting” alert covers it." : "Recorded; admin alerts were off.",
    };
    case "review": return { title: "Flagged: needs a decision", note: `Late for ${text(f.overdue_minutes)} min. Not cancelled automatically (${text(f.reason).replace(/_/g, " ")}).` };
    case "stale": return { title: "Flagged: still open after a long time", note: `Open for ${text(f.age_minutes)} min.` };
    case "customer_delay": return { title: e.decision === "notified_customer" ? "Customer told it is running late" : "Past the promised time", note: e.decision === "notified_customer" ? undefined : "Too old for a “running late” message; flagged for a decision instead." };
    case "payment_reminder": return { title: "Customer reminded to pay" };
    case "customer_review": return { title: "Customer told we are checking the order", note: "Sent once, when the order was flagged for a decision. No new time was promised." };
    case "auto_cancel": return e.decision === "cancelled"
      ? { title: "Cancelled automatically", note: `Rule: ${text(f.rule).replace(/_/g, " ")} · waited ${text(f.waited_minutes)} min of ${text(f.limit_minutes)} · refund: ${text(f.refund)}` }
      : { title: "Automatic cancellation failed", note: text(f.error) || undefined };
    // 0079: one row per silence of the rider holding the order. `kind` says what stopped (no app check-in at all, or
    // the app checks in and sends no location); the times are the last ones the database holds; `minutes` is the limit.
    case "rider_unreachable": {
      const gpsOnly = text(f.kind) === "no_gps";
      const last = text(gpsOnly ? f.last_gps_at : f.last_contact_at);
      const lastAt = last && !Number.isNaN(new Date(last).getTime()) ? formatDateTime(last) : "";
      return { title: gpsOnly ? "No location from the rider" : "No contact from the rider", note: `${gpsOnly ? "The rider's app is checking in and no GPS fix is arriving" : "No app check-in and no GPS fix from the rider"}${lastAt ? `; last heard ${lastAt}` : ""}${text(f.minutes) ? ` (limit ${text(f.minutes)} min)` : ""}. ${e.decision === "notified_admins" ? "Admins were notified. " : ""}The flag clears by itself when the rider is heard from again.` };
    }
    case "review_cleared": return { title: `Kept open${text(f.by) ? ` by ${text(f.by)}` : ""}`, note: text(f.note) || undefined };
    default: return { title: e.rule.replace(/_/g, " "), note: e.decision.replace(/_/g, " ") };
  }
}

/**
 * The order's record, oldest first: every status change stored in `order_status_history` and every
 * automated timing decision stored in `order_sla_events`, each with its own timestamp. Nothing is
 * inferred and no future step is drawn.
 */
export function OrderEventLog({ history, events }: { history: HistoryEntry[]; events: SlaEvent[] }) {
  const rows = [
    ...history.map((h, i) => ({ key: `h${i}`, at: h.created_at, auto: false, title: ORDER_STATUS_META[h.status]?.label ?? h.status, who: h.actor_role ? ROLE[h.actor_role] ?? h.actor_role : null, note: h.note })),
    ...events.map((e) => { const l = slaLine(e); return { key: `e${e.id}`, at: e.created_at, auto: e.actor === "system", title: l.title, who: e.actor === "system" ? "automatic" : null, note: l.note ?? null }; }),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  if (!rows.length) return <p className="text-sm text-ink-3">No events are recorded for this order.</p>;
  return (
    <ol className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="flex items-start gap-2.5">
          {r.auto ? <Bot className="mt-0.5 h-4 w-4 shrink-0 text-ink-4" aria-hidden /> : <Circle className="mt-1 h-2.5 w-2.5 shrink-0 fill-brand-600 text-brand-600" aria-hidden />}
          <div className={cn("min-w-0 text-sm", r.auto && "text-ink-2")}>
            <p className="font-medium text-ink">{r.title}{r.who ? <span className="font-normal text-ink-3"> · {r.who}</span> : null}</p>
            <p className="text-xs tabular text-ink-3">{formatDateTime(r.at)}</p>
            {r.note ? <p className="mt-0.5 break-words text-xs text-ink-2">{r.note}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
