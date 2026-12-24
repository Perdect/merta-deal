import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, Clock, Info, TimerOff } from "lucide-react";
import { DataTable, OrderStatusPill, PaymentStatusPill, StatusPill, paymentMethodLabel, rupees, type Column, type Tone } from "@/components/admin/kit";
import { ACTIVE, GROUP_NOTE, STAGE_LABEL, minutesWords, type AttentionGroup, type AttentionKind, type AttentionReason, type OrderAttention, type OrderSla, type ReasonTone, type SlaSnapshot } from "@/lib/orders/attention";
import { orderTask, type OrderTask, type TaskAddress } from "@/lib/orders/task";
import type { QueueRow } from "@/lib/data/order-sla";
import { ORDER_STATUS_META } from "@/lib/order-status";
import { unansweredWords } from "@/lib/orders/rider";
import { OrderTaskRow, RiderLine } from "./order-task-row";
import { OrderCard, OrderCards } from "./order-card";
import { LiveMinutes } from "./live-clock";
import { OrderRowAction } from "./row-action";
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

/* ================================================================================================
 * The Orders screen's two ways of showing orders, shared with the development preview so both draw
 * the same thing: the "Needs attention" queue as task rows, and the plain lists as a light table.
 * ============================================================================================== */

const PAID = new Set(["paid", "authorized"]);

/** One queue row as a task (stage, lateness, customer, money, rider, guidance, one next step), from the order's own columns and assignment rows only. */
export function queueRowTask({ order: o, sla, attention, group, rider }: QueueRow): OrderTask {
  return orderTask({
    id: o.id, orderNumber: o.order_number, attention, sla, status: o.status, group, rider,
    address: o.address_snapshot as TaskAddress, customerName: o.customer?.full_name, createdAt: o.created_at, total: o.total,
    paymentLabel: paymentMethodLabel(o.payment_method), paid: PAID.has(o.payment_status),
    timeAgo,
  });
}

export type QueueGroup = { key: AttentionGroup; label: string; rows: QueueRow[] };
const GROUP_DOT: Record<AttentionGroup, string> = { decide: "bg-danger", delivery: "bg-danger", rider: "bg-warning", payment: "bg-warning", late: "bg-warning", new: "bg-ink-4" };
/** The count beside a group's heading, in the group's own urgency. */
const GROUP_COUNT: Record<AttentionGroup, string> = {
  decide: "bg-danger text-white", delivery: "bg-danger text-white",
  rider: "bg-warning-50 text-warning ring-1 ring-inset ring-warning/30", payment: "bg-warning-50 text-warning ring-1 ring-inset ring-warning/30", late: "bg-warning-50 text-warning ring-1 ring-inset ring-warning/30",
  new: "bg-surface-2 text-ink-2 ring-1 ring-inset ring-line-2",
};
const groupId = (g: AttentionGroup) => `queue-${g}`;

/**
 * The "Needs attention" queue. With more than one kind of problem a line of chips at the top says how
 * many of each there are and jumps to it (from tablet width up; a phone goes straight to the orders); then each group has its heading, its count and one line
 * saying what the group is (said once there, not on every order), and one card per order. Cards are
 * keyed by order id, so a live refresh or a reconnect updates a card in place and can never add a
 * second one for the same order.
 */
export function AttentionQueue({ groups, viewHref, selectedId }: { groups: QueueGroup[]; viewHref: (id: string) => string; selectedId: string | null }) {
  return (
    <div className="space-y-6">
      {groups.length > 1 ? (
        <nav aria-label="Jump to a group" className="hidden flex-wrap gap-1.5 sm:flex">
          {groups.map((g) => (
            <a key={g.key} href={`#${groupId(g.key)}`} className="tap inline-flex h-8 items-center gap-1.5 rounded-full border border-line-2 bg-card px-3 text-xs font-semibold text-ink-2 transition-colors duration-150 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-600 pointer-coarse:h-11">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", GROUP_DOT[g.key])} aria-hidden />
              <span className="tabular text-ink">{g.rows.length}</span>{g.label}
            </a>
          ))}
        </nav>
      ) : null}
      {groups.map((g) => (
        <section key={g.key} id={groupId(g.key)} aria-labelledby={`${groupId(g.key)}-title`} className="scroll-mt-20">
          {/* On a phone the heading is a section label that stays under the top bar while its orders scroll past
              (its own child of the section, so it sticks for exactly as long as the group is on screen). */}
          <div className="px-1 max-sm:sticky max-sm:top-[calc(3.5rem+env(safe-area-inset-top))] max-sm:z-[5] max-sm:-mx-3 max-sm:bg-surface/90 max-sm:px-4 max-sm:py-2 max-sm:backdrop-blur-md">
            <h2 id={`${groupId(g.key)}-title`} className="flex items-center gap-2 font-display text-[15px] font-bold text-ink max-sm:text-xs max-sm:uppercase max-sm:tracking-[0.07em] max-sm:text-ink-2">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", GROUP_DOT[g.key])} aria-hidden />
              {g.label}
              <span className={cn("min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-[18px] tracking-normal tabular", GROUP_COUNT[g.key])}>{g.rows.length}<span className="sr-only">{g.rows.length === 1 ? " order" : " orders"}</span></span>
            </h2>
          </div>
          <p className="mb-2 mt-0.5 px-1 text-xs text-ink-3 max-sm:mb-2.5 max-sm:mt-0">{GROUP_NOTE[g.key]}</p>
          <OrderCards>
            {g.rows.map((r) => <OrderTaskRow key={r.order.id} variant="card" task={queueRowTask(r)} viewHref={viewHref(r.order.id)} group={g.key} selected={selectedId === r.order.id} />)}
          </OrderCards>
        </section>
      ))}
    </div>
  );
}

/** Reasons worth a pill on a list row. Lateness sits in the status cell; "to pack", "to accept" and an unpaid order are what the status, payment and button already say. */
const PILL_KINDS: AttentionKind[] = ["review", "delivery_failed", "rider_unreachable", "unattended", "no_rider", "rider_wait", "upi_check", "item_exception", "old"];
function topReason(a: OrderAttention) {
  for (const k of PILL_KINDS) { const r = a.reasons.find((x) => x.kind === k); if (r) return r; }
  return null;
}

/**
 * Columns for the plain lists (In progress, Delivered, Cancelled, All): order number with the customer
 * and item count (and at most one pill, the most serious reason, on an open order), status with its
 * lateness or due time in the same cell, payment, total, placed, and the next-step button.
 */
export function orderListColumns(viewHref: (id: string) => string): Column<QueueRow>[] {
  const now = Date.now();
  return [
    { key: "order", header: "Order", render: ({ order: o, attention: a }) => {
      const name = (o.address_snapshot as TaskAddress)?.full_name?.trim() || o.customer?.full_name?.trim() || null;
      const pill = ACTIVE.includes(o.status) ? topReason(a) : null;
      return (
        <span className="block min-w-0 @max-lg:max-w-full">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link href={viewHref(o.id)} scroll={false} className="font-semibold tabular text-ink hover:text-brand-700 hover:underline pointer-coarse:-my-3 pointer-coarse:py-3">{o.order_number}</Link>
            {pill ? <StatusPill tone={PILL[pill.tone]}>{pill.label}</StatusPill> : null}
          </span>
          <span className="block truncate text-xs text-ink-3">{[name, `${o.item_count} ${o.item_count === 1 ? "item" : "items"}`].filter(Boolean).join(" · ")}</span>
        </span>
      );
    } },
    { key: "status", width: "190px", header: "Status", render: ({ order: o, attention: a }) => {
      const open = ACTIVE.includes(o.status);
      const note = a.lateMinutes != null ? <LiveMinutes since={a.lateSince} base={a.lateMinutes} asOf={a.asOf} suffix=" late" className="text-xs font-semibold text-danger" />
        : a.onHold ? <span className="text-xs text-ink-3">Scheduled · not due yet</span>
        : open && o.promised_at ? <span className="whitespace-nowrap text-xs tabular text-ink-3">due {clock(o.promised_at, now)}</span>
        : !open && o.delivered_at ? <span className="whitespace-nowrap text-xs tabular text-ink-3" title={formatDateTime(o.delivered_at)}>{clock(o.delivered_at, now)}</span>
        : null;
      return <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 @max-lg:justify-end"><OrderStatusPill status={o.status} />{note}</span>;
    } },
    { key: "paystatus", width: "150px", header: "Payment", render: ({ order: o }) => <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 @max-lg:justify-end"><span className="text-xs text-ink-2">{paymentMethodLabel(o.payment_method)}</span><PaymentStatusPill status={o.payment_status} /></span> },
    { key: "total", width: "100px", header: "Total", align: "right", render: ({ order: o }) => <span className="font-semibold tabular">{rupees(o.total)}</span> },
    { key: "placed", width: "110px", header: "Placed", hideBelow: "xl", render: ({ order: o }) => <span className="whitespace-nowrap text-xs text-ink-3" title={formatDateTime(o.created_at)}>{timeAgo(o.created_at)}{o.delivery_type !== "standard" ? <span className="block capitalize">{o.delivery_type}</span> : null}</span> },
    { key: "act", width: "180px", header: <span className="sr-only">Next step</span>, align: "right", render: ({ order: o, attention: a }) => <OrderRowAction orderId={o.id} orderNumber={o.order_number} step={a.next} viewHref={viewHref(o.id)} /> },
  ];
}

/** One order of a plain list as the shared order card: the same facts and words as its table row, laid out for a phone. */
function ListCard({ row, viewHref, selected }: { row: QueueRow; viewHref: string; selected: boolean }) {
  const { order: o, attention: a, rider } = row;
  const open = ACTIVE.includes(o.status);
  const task = queueRowTask(row);
  const pill = open ? topReason(a) : null;
  // Before it is packed no rider is asked: nothing to say about one (the table has no rider column either).
  const riderToSay = open && !(rider.kind === "none" && !rider.packed && !unansweredWords(rider));
  const aside = a.lateMinutes != null ? <LiveMinutes since={a.lateSince} base={a.lateMinutes} asOf={a.asOf} suffix=" late" className="text-[13px] font-bold tabular text-danger" />
    : a.onHold ? <span className="text-xs text-ink-3">Scheduled · not due yet</span>
    : open && o.promised_at ? <span className="whitespace-nowrap text-xs tabular text-ink-3">due {clock(o.promised_at, a.asOf)}</span>
    : !open && o.delivered_at ? <span className="whitespace-nowrap text-xs tabular text-ink-3" title={formatDateTime(o.delivered_at)}>{clock(o.delivered_at, a.asOf)}</span>
    : task.when ? <span className="whitespace-nowrap text-xs text-ink-3">{task.when}</span>
    : null;
  return (
    <OrderCard href={viewHref} orderNumber={o.order_number} label={`Order ${o.order_number}, ${ORDER_STATUS_META[o.status]?.short ?? o.status}. Open details`}
      tone={open ? task.tone : "none"} selected={selected} hasStep={Boolean(a.next)}
      pills={<><OrderStatusPill status={o.status} />{pill ? <StatusPill tone={PILL[pill.tone]}>{pill.label}</StatusPill> : null}</>}
      aside={aside}
      who={task.customer} where={[task.area, `${o.item_count} ${o.item_count === 1 ? "item" : "items"}`].filter(Boolean).join(" · ")}
      money={rupees(o.total)} pay={<PaymentStatusPill status={o.payment_status} method={o.payment_method} />}
      rider={riderToSay ? <RiderLine rider={rider} asOf={a.asOf} orderNumber={o.order_number} showCall={a.next?.key !== "call_rider"} /> : null}
      action={<OrderRowAction orderId={o.id} orderNumber={o.order_number} step={a.next} viewHref={viewHref} />} />
  );
}

/** A white card for "nothing here", in the same shape as the order cards. */
export function OrdersEmptyCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border border-line bg-card shadow-card sm:rounded-xl", className)}>{children}</div>;
}

/**
 * A plain list of orders (In progress, Delivered, Cancelled, All). On a phone each order is one card,
 * the same card the queue uses; from `sm` up it is the table. Both are drawn from the same rows, and
 * only one of them is ever displayed.
 */
export function OrderList({ rows, viewHref, selectedId, empty }: { rows: QueueRow[]; viewHref: (id: string) => string; selectedId: string | null; empty: React.ReactNode }) {
  return (
    <>
      <div className="sm:hidden">
        {rows.length === 0 ? <OrdersEmptyCard>{empty}</OrdersEmptyCard> : (
          <OrderCards label="Orders">
            {rows.map((r) => <ListCard key={r.order.id} row={r} viewHref={viewHref(r.order.id)} selected={selectedId === r.order.id} />)}
          </OrderCards>
        )}
      </div>
      <DataTable className="max-sm:hidden" caption="Orders" rows={rows} rowKey={(r) => r.order.id} selectedKey={selectedId} empty={empty} columns={orderListColumns(viewHref)} />
    </>
  );
}
