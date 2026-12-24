import { Panel, StatusPill } from "@/components/admin/kit";
import type { Setting } from "@/types/app";

/**
 * The automatic-cancellation policy as it is set right now, read from the same `settings` rows the form
 * below edits (so it also reflects a value saved a moment ago). When the order-timing settings are not
 * in the database yet (migration 0062 not applied) it says so instead of showing defaults.
 */
export function TimingPolicyPanel({ settings }: { settings: Setting[] }) {
  const get = (key: string) => settings.find((s) => s.key === key)?.value;
  const num = (key: string) => { const v = get(key); return typeof v === "number" ? v : null; };
  const on = (key: string) => get(key) === true;

  if (get("order_sla_enabled") === undefined) {
    return (
      <Panel title="Order timing" description="Stage targets, delay alerts and the automatic-cancellation policy.">
        <StatusPill tone="neutral">Not switched on yet</StatusPill>
        <p className="mt-2 text-xs text-ink-3">These settings appear here once database migration 0062 is applied. Until then the only automatic cancellation is the one under Payments: an unpaid online order is cancelled after &ldquo;Cancel unpaid online orders after (minutes)&rdquo;.</p>
      </Panel>
    );
  }

  const watching = on("order_sla_enabled");
  const payWindow = num("payment_pending_minutes");
  const unacceptedMin = num("order_auto_cancel_unaccepted_minutes");
  const review = num("order_sla_review_minutes");
  const autoAccept = on("auto_accept_orders");
  const row = "flex items-start justify-between gap-3 py-2.5";
  return (
    <Panel title="What is cancelled automatically" description="Only orders with nothing to refund and nothing in progress. Change these under Order timing and delays." flush>
      <ul className="divide-y divide-line border-t border-line px-4 sm:px-5">
        <li className={row}>
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">Online or UPI order never paid</p>
            <p className="mt-0.5 text-xs text-ink-3">{payWindow != null ? `After ${payWindow} minutes. ` : ""}Nothing was paid, so nothing is refunded. Never when the customer has said they paid by UPI.</p>
          </div>
          <StatusPill tone={on("order_auto_cancel_unpaid") ? "amber" : "neutral"}>{on("order_auto_cancel_unpaid") ? "On" : "Off"}</StatusPill>
        </li>
        <li className={row}>
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">Cash order nobody confirmed</p>
            <p className="mt-0.5 text-xs text-ink-3">{unacceptedMin != null ? `After ${unacceptedMin} minutes, ` : ""}only while it is still &ldquo;placed&rdquo;: not confirmed, not packed, no rider. Off unless you switch it on.{autoAccept ? " Orders are confirmed automatically at the moment, so this has nothing to act on." : ""}{!watching && on("order_auto_cancel_unaccepted") ? " Order timing is switched off, so this is not running." : ""}</p>
          </div>
          <StatusPill tone={on("order_auto_cancel_unaccepted") && watching ? "amber" : "neutral"}>{on("order_auto_cancel_unaccepted") ? (watching ? "On" : "On · not running") : "Off"}</StatusPill>
        </li>
        <li className="py-2.5">
          <p className="text-sm font-medium text-ink">Never cancelled automatically</p>
          <p className="mt-0.5 text-xs text-ink-3">Paid orders, UPI the customer says they paid, confirmed or packed orders, orders with a rider, and wholesale orders. {watching ? (review ? `When one is ${review} minutes past its target it is flagged “needs a decision” and admins are told once; a person decides.` : "Flagging for a decision is off (0 minutes).") : "Order timing is switched off, so nothing is flagged either."}</p>
        </li>
        <li className="py-2.5">
          <p className="text-sm font-medium text-ink">What the customer is told</p>
          <p className="mt-0.5 text-xs text-ink-3">
            {(() => { const d = num("order_sla_customer_delay_minutes"); return d ? `Running late: one message when the order is ${d} minutes past the promised time. ` : "Running late: no message (set to 0). "; })()}
            {get("order_sla_customer_review_notice") === undefined ? "" : on("order_sla_customer_review_notice") ? "Needs a decision: one message that your team is checking the order and that they can call or message to cancel. " : "Needs a decision: no message (switched off). "}
            Cancelled: always told, with the reason. No message ever promises a new time. A refund is shown as done only after the bank or Razorpay confirms it.
          </p>
        </li>
        <li className="py-2.5">
          <p className="text-xs text-ink-3">Every automatic decision is recorded with the facts it was based on and shows in that order&rsquo;s Timeline. A cancellation uses the same steps as cancelling by hand: stock goes back, the customer is told.</p>
        </li>
      </ul>
    </Panel>
  );
}
