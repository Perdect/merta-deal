import { notFound } from "next/navigation";
import Link from "next/link";
import { Suspense } from "react";
import { CheckCircle2 } from "lucide-react";
import { AdminShell } from "@/components/admin/kit/shell";
import { PortalTheme } from "@/components/shared/portal-theme";
import { AdminPageHeader, DataTable, EmptyBlock, ListToolbar, OrderStatusPill, PaymentStatusPill, QuickView, StatusPill, paymentMethodLabel, rupees, type Column } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { OrderFacts } from "@/components/admin/order-summary";
import { OrderRowAction } from "@/components/admin/orders-sla/row-action";
import { ReasonPills, TimingStatus } from "@/components/admin/orders-sla/attention-ui";
import { TimingPolicyPanel } from "@/components/admin/orders-sla/timing-policy";
import { refundWords, stockAndRiderWords } from "@/components/admin/orders-sla/words";
import { GROUP_LABEL, attentionGroup, minutesWords, needsAttention, orderAttention, type AttentionGroup, type OrderSla, type SlaAction, type SlaSnapshot, type SlaStage } from "@/lib/orders/attention";
import type { OrderListRow } from "@/lib/data/admin";
import type { OrderTiming, QueueRow, SlaEvent } from "@/lib/data/order-sla";
import type { OrderTracking, Setting } from "@/types/app";
import { cn, formatDateTime, formatTime } from "@/lib/utils";

/**
 * Development only (404 in production): the Orders queue, list and order panel with made-up orders, so
 * the layout can be checked at phone and desktop widths without a staff sign-in. Nothing here reads or
 * writes the database; the names, numbers and amounts are samples.
 *   ?state=on        order timing live (default)
 *   ?state=off       migration 0062 not applied: the fallback from promised time, exceptions and UPI
 *   ?state=stalled   timing live but the every-minute check has not run for a while
 *   ?state=empty     nothing needs attention
 *   ?tab=active      the plain list instead of the queue
 *   ?view=<n>        opens the order panel for sample n
 *   ?settings=1      the cancellation policy panel as Settings shows it
 */
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60000).toISOString();
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type Sample = { n: number; status: OrderListRow["status"]; placed: number; promisedIn: number; method?: OrderListRow["payment_method"]; pay?: OrderListRow["payment_status"]; exception?: string; stage: SlaStage; action: SlaAction; start: number; target: number; review?: string; upiClaimed?: number; rider?: boolean; offer?: boolean; scheduledIn?: number };
const SAMPLES: Sample[] = [
  { n: 1, status: "confirmed", placed: 1050, promisedIn: -1015, stage: "packing", action: "pack", start: 1050, target: 15, review: "confirmed" },
  { n: 2, status: "ready_for_pickup", placed: 48, promisedIn: -13, exception: "no_rider", stage: "rider", action: "find_rider", start: 30, target: 10 },
  { n: 3, status: "placed", placed: 22, promisedIn: 13, method: "upi", pay: "pending", stage: "payment", action: "confirm_payment", start: 18, target: 10, upiClaimed: 18 },
  { n: 4, status: "out_for_delivery", placed: 70, promisedIn: -35, stage: "delivery", action: "chase_delivery", start: 40, target: 25, rider: true },
  { n: 5, status: "preparing", placed: 24, promisedIn: 11, stage: "packing", action: "pack", start: 24, target: 15 },
  { n: 6, status: "confirmed", placed: 4, promisedIn: 31, stage: "packing", action: "pack", start: 4, target: 15 },
  { n: 7, status: "confirmed", placed: 2, promisedIn: 33, stage: "packing", action: "pack", start: 2, target: 15 },
  { n: 8, status: "rider_assigned", placed: 19, promisedIn: 16, stage: "delivery", action: "chase_pickup", start: 5, target: 25, rider: true },
  { n: 9, status: "ready_for_pickup", placed: 14, promisedIn: 21, stage: "rider", action: "find_rider", start: 3, target: 10, offer: true },
  { n: 10, status: "confirmed", placed: 200, promisedIn: 240, stage: "packing", action: "pack", start: -120, target: 15, scheduledIn: 120 },
  { n: 11, status: "placed", placed: 6, promisedIn: 29, method: "upi", pay: "pending", stage: "payment", action: "await_payment", start: 6, target: 30 },
];

function listRow(s: Sample): OrderListRow {
  return {
    id: uid(s.n), order_number: `SAMPLE-${String(s.n).padStart(3, "0")}`, short_code: `S${s.n}`, status: s.status, payment_method: s.method ?? "cod", payment_status: s.pay ?? "cod_pending",
    total: 180 + s.n * 73, item_count: (s.n % 4) + 1, delivery_type: s.scheduledIn ? "scheduled" : "standard", created_at: ago(s.placed), promised_at: ago(-s.promisedIn), delivered_at: null,
    address_snapshot: { full_name: `Sample customer ${String.fromCharCode(64 + s.n)}`, phone: "0000000000" }, exception: s.exception ?? null, exception_at: s.exception ? ago(20) : null, accepted_at: null,
    scheduled_slot_start: s.scheduledIn ? ago(-s.scheduledIn) : null, customer: null,
    delivery_assignments: s.rider ? [{ status: s.status === "out_for_delivery" ? "picked_up" : "accepted", expires_at: ago(0), rider: { user: { full_name: "Sample rider", phone: "0000000000" } } }] : s.offer ? [{ status: "offered", expires_at: ago(-2), rider: null }] : [],
  } as OrderListRow;
}
function slaRow(s: Sample): OrderSla {
  const hold = Boolean(s.scheduledIn);
  const stageLate = hold ? 0 : Math.max(0, s.start - s.target); const promiseLate = hold ? 0 : Math.max(0, -s.promisedIn);
  const late = Math.max(stageLate, promiseLate);
  return {
    id: uid(s.n), order_number: `SAMPLE-${String(s.n).padStart(3, "0")}`, status: s.status, channel: "retail", stage: s.stage, action: s.action,
    waiting_on: s.action === "await_payment" || s.action === "customer_reply" ? "customer" : s.stage === "delivery" ? "rider" : "shop",
    clock_start: ago(s.start), target_minutes: s.target, due_at: ago(s.start - s.target), stage_late_minutes: stageLate, on_hold: hold,
    promised_at: ago(-s.promisedIn), promise_late_minutes: promiseLate, is_late: late > 0, late_since: late > 0 ? ago(late) : null, late_minutes: late,
    age_minutes: hold ? 0 : s.placed, is_stale: !hold && s.placed >= 180, paid: false, upi_waiting: s.method === "upi" && s.pay === "pending", upi_claimed_at: s.upiClaimed ? ago(s.upiClaimed) : null,
    has_rider: Boolean(s.rider), review_reason: s.review ?? null, review_at: s.review ? ago(s.placed - 75) : null, delayed_at: promiseLate >= 10 ? ago(promiseLate - 10) : null,
  };
}
function queueRow(s: Sample, live: boolean): QueueRow {
  const order = listRow(s); const sla = live ? slaRow(s) : null;
  const attention = orderAttention(order, sla, {
    now: NOW, upi: { waiting: s.method === "upi" && s.pay === "pending", claimed_at: s.upiClaimed ? ago(s.upiClaimed) : null },
    rider: s.rider ? { phone: "0000000000" } : null, offerOpen: Boolean(s.offer),
  });
  return { order, sla, attention, group: attentionGroup(attention) };
}
function snapshot(rows: QueueRow[], lastRunMin: number): SlaSnapshot {
  const orders = rows.map((r) => r.sla!).filter(Boolean);
  return {
    now: new Date(NOW).toISOString(), enabled: true, last_run_at: ago(lastRunMin), last_result: null, last_error: null, last_error_at: null,
    targets: { payment_window: 30, payment_check: 10, accept: 5, packing: 15, rider_wait: 10, delivery: 25, review_after: 60, stale_after: 180, customer_delay: 10 },
    policy: { cancel_unpaid: true, cancel_unaccepted: false, cancel_unaccepted_minutes: 120, auto_accept_orders: true },
    counts: { open: orders.length, late: orders.filter((o) => o.is_late).length, review: orders.filter((o) => o.review_at).length, stale: orders.filter((o) => o.is_stale).length, on_hold: orders.filter((o) => o.on_hold).length, by_stage: { payment: 0, acceptance: 0, packing: 0, rider: 0, delivery: 0 } },
    orders,
  };
}
function tracking(r: QueueRow): OrderTracking {
  const o = r.order;
  return {
    order: { ...o, user_id: uid(900), subtotal: Number(o.total) - 25, item_discount: 12, coupon_discount: 0, coupon_code: null, delivery_fee: 25, platform_fee: 0, tax_amount: 0, rider_earning: 30, delivery_instructions: "Sample instruction: ring the bell twice", customer_note: null, cancel_reason: null, reject_reason: null, scheduled_slot_end: null,
      address_snapshot: { full_name: (o.address_snapshot as { full_name: string }).full_name, phone: "0000000000", house: "Sample house 1", street: "Sample street", area: "Sample area", city: "Merta City", pincode: "000000" } },
    items: [1, 2].map((i) => ({ id: uid(700 + i), product_id: uid(800 + i), product_name: `Sample product ${i}`, pack_label: "1 pack", image_url: null, quantity: i, unit_price: 60, line_total: 60 * i })),
    history: [{ status: "placed", note: null, created_at: o.created_at, actor_role: "customer" }, ...(o.status !== "placed" ? [{ status: "confirmed" as const, note: "Confirmed automatically", created_at: o.created_at, actor_role: null }] : []), ...(["ready_for_pickup", "rider_assigned", "out_for_delivery"].includes(o.status) ? [{ status: "ready_for_pickup" as const, note: null, created_at: ago(30), actor_role: "admin" as const }] : [])],
    pickup: { name: "Sample pickup point", phone: null, address_line1: "Sample road", area: "Sample area", lat: null, lng: null },
    payment: { provider: o.payment_method === "upi" ? "upi" : "cod", method: o.payment_method, status: o.payment_status, amount: Number(o.total), provider_order_id: null, refund_required: false },
    assignment: o.delivery_assignments?.[0]?.rider ? { id: uid(600), status: o.delivery_assignments[0].status, accepted_at: ago(40), picked_up_at: null, delivered_at: null, distance_km: 2, earning: 30, cod_amount: Number(o.total), expires_at: ago(0), rider: { name: "Sample rider", phone: "0000000000", avatar_url: null, vehicle_type: "bike", vehicle_number: "SAMPLE 0000", rating_avg: 0 }, last_location: null } : null,
    customer: { name: "Sample customer", phone: "0000000000" }, delivery_otp: null, otp_locked: false, can_review: false, reviews: [], viewer: "admin",
  } as unknown as OrderTracking;
}
const POLICY_SETTINGS = ([
  ["order_sla_enabled", true], ["payment_pending_minutes", 30], ["order_auto_cancel_unpaid", true], ["order_auto_cancel_unaccepted", false],
  ["order_auto_cancel_unaccepted_minutes", 120], ["order_sla_review_minutes", 60], ["auto_accept_orders", true],
] as const).map(([key, value]) => ({ key, value, group: "order_timing", label: key, description: null, is_public: false, updated_at: new Date(NOW).toISOString(), updated_by: null })) as unknown as Setting[];

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string; view?: string; tab?: string; settings?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state = "on", view, tab, settings } = await searchParams;
  const live = state !== "off";
  const all = (state === "empty" ? SAMPLES.filter((s) => [8, 9, 10].includes(s.n)) : SAMPLES).map((s) => queueRow(s, live));
  const queue = all.filter((r) => needsAttention(r.attention)).sort((a, b) => a.attention.rank - b.attention.rank || (b.attention.lateMinutes ?? -1) - (a.attention.lateMinutes ?? -1));
  const groups = (["decide", "delivery", "payment", "late", "new"] as AttentionGroup[]).map((g) => ({ key: g, label: GROUP_LABEL[g], rows: queue.filter((r) => r.group === g) })).filter((g) => g.rows.length);
  const snap = live ? snapshot(all, state === "stalled" ? 42 : 0) : undefined;
  const q = (patch: Record<string, string | null>) => { const p = new URLSearchParams({ state, ...(tab ? { tab } : {}) }); for (const [k, v] of Object.entries(patch)) { if (v == null) p.delete(k); else p.set(k, v); } return `?${p}`; };
  const viewHref = (id: string) => q({ view: String(Number(id.slice(-12))) });
  const open = all.find((r) => r.order.id === uid(Number(view)));
  const events: SlaEvent[] = open?.sla?.review_at ? [
    { id: 1, order_id: open.order.id, order_number: open.order.order_number, event_key: "late:packing:x", rule: "late", stage: "packing", decision: "notified_admins", facts: {}, actor: "system", created_at: ago(1035) },
    { id: 2, order_id: open.order.id, order_number: open.order.order_number, event_key: "review:packing:x", rule: "review", stage: "packing", decision: "flagged_review", facts: { reason: "confirmed", overdue_minutes: 60 }, actor: "system", created_at: ago(975) },
  ] : [];
  const timing: OrderTiming | null = open ? { attention: open.attention, sla: open.sla, now: NOW, events, state: live ? "on" : "not_migrated",
    upi: open.order.payment_method === "upi" && open.order.payment_status === "pending" ? { amount: Number(open.order.total), claimed_at: open.sla?.upi_claimed_at ?? (open.order.id === uid(3) ? ago(18) : null), reference: open.order.id === uid(3) ? "SAMPLEREF0001" : null, checked_at: null } : null } : null;

  const columns = (why: boolean): Column<QueueRow>[] => [
    { key: "order", header: "Order", render: ({ order: o, attention: a }) => {
      const pills = a.reasons.filter((r) => r.kind !== "late" && r.kind !== "new"); const top = a.reasons.find((r) => r.kind !== "new") ?? a.reasons[0];
      return (
        <span className="block min-w-0 @max-lg:max-w-full">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1"><Link href={viewHref(o.id)} scroll={false} className="font-medium text-ink hover:text-brand-700 hover:underline pointer-coarse:-my-3 pointer-coarse:py-3">{o.order_number}</Link><ReasonPills reasons={pills} max={2} /></span>
          <span className="block truncate text-xs text-ink-3">{[(o.address_snapshot as { full_name?: string }).full_name, `Code ${o.short_code}`, `${o.item_count} ${o.item_count === 1 ? "item" : "items"}`].join(" · ")}</span>
          {why && top ? <span className="mt-0.5 block max-w-prose text-xs text-ink-2 @lg:line-clamp-2">{top.why}</span> : null}
        </span>
      );
    } },
    { key: "status", width: "150px", header: "Status", render: ({ order: o, attention: a }) => <span className="flex flex-col items-start gap-1 @max-lg:items-end"><OrderStatusPill status={o.status} />{a.lateMinutes != null ? <StatusPill tone="red">{minutesWords(a.lateMinutes)} late</StatusPill> : a.onHold ? <StatusPill tone="neutral">Scheduled · not due yet</StatusPill> : null}</span> },
    { key: "paystatus", width: "170px", header: "Payment", render: ({ order: o }) => <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 @max-lg:justify-end"><span className="text-xs text-ink-2">{paymentMethodLabel(o.payment_method)}</span><PaymentStatusPill status={o.payment_status} /></span> },
    { key: "promised", width: "120px", header: "Promised", hideBelow: "lg", render: ({ order: o }) => <span className="whitespace-nowrap text-xs tabular text-ink-2">{Math.abs(NOW - new Date(o.promised_at!).getTime()) > 12 * 3600e3 ? formatDateTime(o.promised_at) : formatTime(o.promised_at)}</span> },
    { key: "total", width: "110px", header: "Total", align: "right", render: ({ order: o }) => <span className="font-semibold tabular">{rupees(o.total)}</span> },
    { key: "act", width: "190px", header: <span className="sr-only">Next step</span>, align: "right", render: ({ order: o, attention: a }) => <OrderRowAction orderId={o.id} orderNumber={o.order_number} step={a.next} viewHref={viewHref(o.id)} /> },
  ];
  const TABS = [{ value: "", label: "Needs attention", n: queue.length }, { value: "active", label: "In progress", n: all.length }, { value: "done", label: "Delivered", n: 128 }, { value: "cancelled_all", label: "Cancelled", n: 9 }, { value: "all", label: "All orders", n: 137 + all.length }];

  return (
    <div className="theme-admin contents">
      <PortalTheme portal="admin" />
      <AdminShell user={{ name: "Sample Admin", email: "admin@example.test", role: "admin" }} userId={uid(1)} unread={0} counts={{ orders: all.length, requests: 0, payments: 1, wholesale: 0 }} push={{ configured: false, vapidPublicKey: "" }}>
        <div className="motion-safe:animate-page-in">
          <AdminPageHeader title="Orders" description="Sample orders for checking the layout. What needs you comes first, with the reason and the next step on each order." />
          <nav aria-label="Order lists" className="mb-4 flex gap-1 overflow-x-auto border-b border-line no-scrollbar">
            {TABS.map((t) => { const on = (tab ?? "") === t.value; return (
              <Link key={t.value || "queue"} href={q({ tab: t.value || null, view: null })} scroll={false} aria-current={on ? "page" : undefined} className={cn("-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm pointer-coarse:min-h-11", on ? "border-brand-600 font-semibold text-brand-800" : "border-transparent font-medium text-ink-3")}>
                {t.label}<span className={cn("min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-[18px] tabular", on ? "bg-brand-600 text-white" : t.value === "" && t.n > 0 ? "bg-danger-50 text-danger" : "bg-surface-2 text-ink-3")}>{t.n}</span>
              </Link>); })}
          </nav>
          <TimingStatus state={live ? "on" : "not_migrated"} snapshot={snap} />
          <Suspense fallback={null}><ListToolbar searchPlaceholder="Order number, customer name or phone" filters={[{ key: "method", label: "Payment method", options: [{ value: "cod", label: "Cash" }, { value: "upi", label: "UPI" }] }]} dateRange /></Suspense>

          {settings ? <div className="mb-4 max-w-md"><TimingPolicyPanel settings={POLICY_SETTINGS} /></div> : null}

          {tab ? <DataTable caption="Orders" rows={all} rowKey={(r) => r.order.id} selectedKey={open?.order.id ?? null} maxHeight={null} columns={columns(false)} />
            : groups.length === 0 ? <div className="rounded-xl border border-line bg-card shadow-card"><EmptyBlock icon={CheckCircle2} title="Nothing needs you right now" description={`${all.length} open orders are moving on time. See In progress.`} /></div>
            : groups.map((g) => (
              <section key={g.key} aria-label={g.label} className="mb-4">
                <h2 className="mb-1.5 flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-3">{g.label}<span className="rounded-full bg-surface-2 px-1.5 text-[11px] leading-[18px] tabular text-ink-2">{g.rows.length}</span></h2>
                <DataTable caption={g.label} rows={g.rows} rowKey={(r) => r.order.id} selectedKey={open?.order.id ?? null} maxHeight={null} columns={columns(true)} />
              </section>
            ))}

          {open && timing ? (
            <Suspense fallback={null}>
              <QuickView title={`Order ${open.order.order_number}`} description={`Placed ${formatDateTime(open.order.created_at)}`} fullHref="#"
                footer={<div className="space-y-2"><p className="text-xs font-semibold text-ink-3">Actions for this order (sample buttons; the real panel runs the order&rsquo;s own actions)</p><div className="flex flex-wrap gap-2">{open.attention.next ? <Button size="sm">{open.attention.next.label}</Button> : null}<Button size="sm" variant="outline" className="text-danger">Cancel order</Button></div><p className="text-xs text-ink-3">Cancel says: {stockAndRiderWords(null)} {refundWords(open.order)}</p></div>}>
                <OrderFacts t={tracking(open)} compact timing={timing} />
              </QuickView>
            </Suspense>
          ) : null}
        </div>
      </AdminShell>
    </div>
  );
}
