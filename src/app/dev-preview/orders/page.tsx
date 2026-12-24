import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CheckCircle2, SearchX } from "lucide-react";
import { AdminShell } from "@/components/admin/kit/shell";
import { PortalTheme } from "@/components/shared/portal-theme";
import { EmptyBlock, ListToolbar, QuickView } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { OrderFacts } from "@/components/admin/order-summary";
import { AttentionQueue, OrderList, OrdersEmptyCard, TimingStatus, type QueueGroup } from "@/components/admin/orders-sla/attention-ui";
import { OrdersHeader, OrderTabs, StageChips } from "@/components/admin/orders-sla/orders-screen";
import { TimingPolicyPanel } from "@/components/admin/orders-sla/timing-policy";
import { refundWords, stockAndRiderWords } from "@/components/admin/orders-sla/words";
import { OverlayClearance } from "@/components/admin/orders-sla/overlay-clearance";
import { GROUP_LABEL, GROUP_ORDER, attentionGroup, needsAttention, orderAttention, sortByUrgency, type OrderSla, type SlaAction, type SlaSnapshot, type SlaStage } from "@/lib/orders/attention";
import { riderContext, riderFacts } from "@/lib/orders/rider";
import type { OrderListAssignment, OrderListRow } from "@/lib/data/admin";
import type { OrderTiming, QueueRow, SlaEvent } from "@/lib/data/order-sla";
import type { OrderTracking, Setting } from "@/types/app";
import { formatDateTime } from "@/lib/utils";
import OrdersLoading from "@/app/admin/(panel)/orders/loading";
import { MarkDeliveredButton } from "@/components/admin/mark-delivered";

/**
 * Development only (404 in production): the Orders queue, list and order panel with made-up orders, so
 * the layout can be checked at phone and desktop widths without a staff sign-in. Nothing here reads or
 * writes the database; the names, numbers and amounts are samples.
 *   ?state=on        order timing live (default)
 *   ?state=off       migration 0062 not applied: the fallback from promised time, exceptions and UPI
 *   ?state=stalled   timing live but the every-minute check has not run for a while
 *   ?state=empty     nothing needs attention
 *   ?tab=active      the plain list instead of the queue (also done, cancelled_all, all)
 *   ?stage=packing   with tab=active: one stage of the open orders (also ready, on_the_way), to see the stage chips
 *   ?view=<n>        opens the order panel for sample n (15 = out with a rider, 2 = no rider found, 16 = offer out, 3 = UPI to check)
 *   ?settings=1      the cancellation policy panel as Settings shows it
 *   ?loading=1       the list's loading placeholder (what shows while the Orders page streams)
 */
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60000).toISOString();
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** One rider request on a sample order. Times are minutes ago; `left` is the seconds an open offer still has. */
type Offer = { status: OrderListAssignment["status"]; offered: number; left?: number; answered?: number; picked?: number; atShop?: number; atDoor?: number; rider?: string; phone?: string | null };
type Sample = { n: number; status: OrderListRow["status"]; placed: number; promisedIn: number; method?: OrderListRow["payment_method"]; pay?: OrderListRow["payment_status"]; exception?: string; stage: SlaStage; action: SlaAction; start: number; target: number; review?: string; upiClaimed?: number; offers?: Offer[]; scheduledIn?: number };
const held = (status: "accepted" | "picked_up", o: Partial<Offer> & { offered: number }): Offer => ({ rider: "Sample rider A", phone: "0000000000", ...o, status });
const SAMPLES: Sample[] = [
  // Needs a decision: never packed; and out with a rider far past its time (the rider and a call link show on the card).
  { n: 1, status: "confirmed", placed: 1050, promisedIn: -1015, stage: "packing", action: "pack", start: 1050, target: 15, review: "confirmed" },
  { n: 15, status: "out_for_delivery", placed: 175, promisedIn: -140, stage: "delivery", action: "chase_delivery", start: 150, target: 25, review: "with_rider", offers: [held("picked_up", { offered: 160, answered: 158, picked: 150 })] },
  // Delivery problems: a failed delivery back at the shop; an item the customer has to approve; a rider who has gone quiet.
  { n: 17, status: "ready_for_pickup", placed: 95, promisedIn: -60, exception: "delivery_failed", stage: "rider", action: "find_rider", start: 12, target: 10, offers: [{ status: "cancelled", offered: 70, answered: 12, rider: "Sample rider B" }] },
  { n: 18, status: "preparing", placed: 16, promisedIn: 19, exception: "item_exception", stage: "packing", action: "customer_reply", start: 16, target: 15 },
  // The rider holding the order has gone quiet (0079, `rider_unreachable`): the card says so and the one step is to call them.
  { n: 20, status: "out_for_delivery", placed: 38, promisedIn: 2, exception: "rider_unreachable", stage: "delivery", action: "chase_delivery", start: 22, target: 25, offers: [held("picked_up", { offered: 26, answered: 25, picked: 22, rider: "Sample rider E" })] },
  // Waiting for a rider: nobody could be offered it (two offers ran out, one declined); earlier offers unanswered and a new one out to two riders.
  { n: 2, status: "ready_for_pickup", placed: 48, promisedIn: -13, exception: "no_rider", stage: "rider", action: "find_rider", start: 30, target: 10, offers: [{ status: "expired", offered: 29, left: -1680 }, { status: "expired", offered: 27, left: -1560 }, { status: "rejected", offered: 25, answered: 24, left: -1440 }] },
  { n: 16, status: "ready_for_pickup", placed: 21, promisedIn: 14, stage: "rider", action: "find_rider", start: 4, target: 10, offers: [{ status: "expired", offered: 4, left: -180 }, { status: "offered", offered: 1, left: 48 }, { status: "offered", offered: 1, left: 43 }] },
  // Payments to check.
  { n: 3, status: "placed", placed: 22, promisedIn: 13, method: "upi", pay: "pending", stage: "payment", action: "confirm_payment", start: 18, target: 10, upiClaimed: 18 },
  // Running late, still moving: on the road (Call rider); accepted but not collected, no phone saved for the rider; in packing.
  { n: 4, status: "out_for_delivery", placed: 70, promisedIn: -35, stage: "delivery", action: "chase_delivery", start: 40, target: 25, offers: [held("picked_up", { offered: 46, answered: 45, picked: 40, atDoor: 3, rider: "Sample rider with a long name C" })] },
  { n: 19, status: "rider_assigned", placed: 64, promisedIn: -29, stage: "delivery", action: "chase_pickup", start: 34, target: 25, offers: [held("accepted", { offered: 35, answered: 34, rider: "Sample rider D", phone: null })] },
  { n: 5, status: "preparing", placed: 24, promisedIn: 11, stage: "packing", action: "pack", start: 24, target: 15 },
  // New work.
  { n: 6, status: "confirmed", placed: 4, promisedIn: 31, stage: "packing", action: "pack", start: 4, target: 15 },
  { n: 7, status: "confirmed", placed: 0, promisedIn: 35, stage: "packing", action: "pack", start: 0, target: 15 },
  // On time: these are under In progress only (a rider on the way to the shop, a first offer inside its window, a scheduled order, an unpaid UPI order).
  { n: 8, status: "rider_assigned", placed: 19, promisedIn: 16, stage: "delivery", action: "chase_pickup", start: 5, target: 25, offers: [held("accepted", { offered: 6, answered: 5, atShop: 1 })] },
  { n: 9, status: "ready_for_pickup", placed: 14, promisedIn: 21, stage: "rider", action: "find_rider", start: 3, target: 10, offers: [{ status: "offered", offered: 1, left: 120 }] },
  { n: 10, status: "confirmed", placed: 200, promisedIn: 240, stage: "packing", action: "pack", start: -120, target: 15, scheduledIn: 120 },
  { n: 11, status: "placed", placed: 6, promisedIn: 29, method: "upi", pay: "pending", stage: "payment", action: "await_payment", start: 6, target: 30 },
];

/** Finished orders, for the Delivered / Cancelled / All tabs only. */
const FINISHED: Sample[] = [
  { n: 12, status: "delivered", placed: 140, promisedIn: -110, stage: "delivery", action: "chase_delivery", start: 0, target: 25 },
  { n: 13, status: "delivered", placed: 1600, promisedIn: -1570, method: "upi", pay: "paid", stage: "delivery", action: "chase_delivery", start: 0, target: 25 },
  { n: 14, status: "cancelled", placed: 300, promisedIn: -270, method: "upi", pay: "pending", stage: "payment", action: "await_payment", start: 0, target: 30 },
];

function listRow(s: Sample): OrderListRow {
  return {
    id: uid(s.n), order_number: `SAMPLE-${String(s.n).padStart(3, "0")}`, short_code: `S${s.n}`, status: s.status, payment_method: s.method ?? "cod", payment_status: s.pay ?? (s.status === "delivered" ? "cod_collected" : "cod_pending"),
    total: 180 + s.n * 73, item_count: (s.n % 4) + 1, delivery_type: s.scheduledIn ? "scheduled" : "standard", created_at: ago(s.placed), promised_at: ago(-s.promisedIn), delivered_at: s.status === "delivered" ? ago(s.placed - 24) : null,
    address_snapshot: { full_name: s.n === 4 ? "Sample customer with a much longer name D" : `Sample customer ${String.fromCharCode(64 + s.n)}`, phone: "0000000000", area: s.n % 3 === 0 ? "" : `Sample area ${s.n}`, pincode: "000000" }, exception: s.exception ?? null, exception_at: s.exception ? ago(20) : null, accepted_at: null,
    scheduled_slot_start: s.scheduledIn ? ago(-s.scheduledIn) : null, customer: null,
    delivery_assignments: (s.offers ?? []).map((a, i): OrderListAssignment => ({
      id: uid(s.n * 100 + i), status: a.status, offered_at: ago(a.offered), expires_at: new Date(NOW + (a.left ?? -60) * 1000).toISOString(),
      responded_at: a.answered != null ? ago(a.answered) : null, picked_up_at: a.picked != null ? ago(a.picked) : null,
      arrived_pickup_at: a.atShop != null ? ago(a.atShop) : null, arrived_customer_at: a.atDoor != null ? ago(a.atDoor) : null,
      rider: a.rider ? { user: { full_name: a.rider, phone: a.phone === undefined ? "0000000000" : a.phone } } : null,
    })),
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
    has_rider: Boolean(s.offers?.some((a) => a.status === "accepted" || a.status === "picked_up")), review_reason: s.review ?? null, review_at: s.review ? ago(s.placed - 75) : null, delayed_at: promiseLate >= 10 ? ago(promiseLate - 10) : null,
  };
}
function queueRow(s: Sample, live: boolean): QueueRow {
  const order = listRow(s); const sla = live ? slaRow(s) : null;
  // The same two steps the live queue takes (`withAttention`): rider facts from the assignment rows, then the rules.
  const rider = riderFacts(order.status, order.delivery_assignments, NOW, sla?.stage === "rider" ? sla.clock_start : null);
  const attention = orderAttention(order, sla, {
    now: NOW, upi: { waiting: s.method === "upi" && s.pay === "pending", claimed_at: s.upiClaimed ? ago(s.upiClaimed) : null },
    ...riderContext(rider),
  });
  return { order, sla, attention, group: attentionGroup(attention), rider };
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
    assignment: ((a) => a ? { id: a.id, status: a.status, accepted_at: a.status === "offered" ? null : a.responded_at, picked_up_at: a.picked_up_at, delivered_at: null, distance_km: 2, earning: 30, cod_amount: Number(o.total), expires_at: a.expires_at, rider: { name: a.rider?.user?.full_name ?? "Sample rider", phone: a.rider?.user?.phone ?? null, avatar_url: null, vehicle_type: "bike", vehicle_number: "SAMPLE 0000", rating_avg: 0 }, last_location: null } : null)(
      (o.delivery_assignments ?? []).find((x) => x.status === "accepted" || x.status === "picked_up") ?? (o.delivery_assignments ?? []).find((x) => x.status === "offered")),
    customer: { name: "Sample customer", phone: "0000000000" }, delivery_otp: null, otp_locked: false, can_review: false, reviews: [], viewer: "admin",
  } as unknown as OrderTracking;
}
const POLICY_SETTINGS = ([
  ["order_sla_enabled", true], ["payment_pending_minutes", 30], ["order_auto_cancel_unpaid", true], ["order_auto_cancel_unaccepted", false],
  ["order_auto_cancel_unaccepted_minutes", 120], ["order_sla_review_minutes", 60], ["auto_accept_orders", true],
] as const).map(([key, value]) => ({ key, value, group: "order_timing", label: key, description: null, is_public: false, updated_at: new Date(NOW).toISOString(), updated_by: null })) as unknown as Setting[];

/** The stage chips under "In progress", by the sample orders' own status. */
const STAGES: { value: string; label: string; statuses: OrderListRow["status"][] | null }[] = [
  { value: "", label: "All open", statuses: null },
  { value: "packing", label: "Packing", statuses: ["confirmed", "preparing"] },
  { value: "ready", label: "Packed · awaiting rider", statuses: ["ready_for_pickup"] },
  { value: "on_the_way", label: "On the way", statuses: ["rider_assigned", "out_for_delivery"] },
];

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string; view?: string; tab?: string; stage?: string; settings?: string; loading?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state = "on", view, tab, stage = "", settings, loading } = await searchParams;
  const live = state !== "off";
  const all = (state === "empty" ? SAMPLES.filter((s) => [8, 9, 10].includes(s.n)) : SAMPLES).map((s) => queueRow(s, live));
  const queue = sortByUrgency(all.filter((r) => needsAttention(r.attention)));
  const groups: QueueGroup[] = GROUP_ORDER.map((g) => ({ key: g, label: GROUP_LABEL[g], rows: queue.filter((r) => r.group === g) })).filter((g) => g.rows.length);
  const snap = live ? snapshot(all, state === "stalled" ? 42 : 0) : undefined;
  const q = (patch: Record<string, string | null>) => { const p = new URLSearchParams({ state, ...(tab ? { tab } : {}), ...(tab === "active" && stage ? { stage } : {}) }); for (const [k, v] of Object.entries(patch)) { if (v == null) p.delete(k); else p.set(k, v); } return `?${p}`; };
  const viewHref = (id: string) => q({ view: String(Number(id.slice(-12))) });
  const finished = FINISHED.map((s) => queueRow(s, false));
  const listRows = tab === "done" ? finished.filter((r) => r.order.status === "delivered") : tab === "cancelled_all" ? finished.filter((r) => r.order.status === "cancelled") : tab === "all" ? [...all, ...finished] : all.filter((r) => { const st = STAGES.find((x) => x.value === stage)?.statuses; return !st || st.includes(r.order.status); });
  const open = [...all, ...finished].find((r) => r.order.id === uid(Number(view)));
  const events: SlaEvent[] = open?.sla?.review_at ? [
    { id: 1, order_id: open.order.id, order_number: open.order.order_number, event_key: "late:packing:x", rule: "late", stage: "packing", decision: "notified_admins", facts: {}, actor: "system", created_at: ago(1035) },
    { id: 2, order_id: open.order.id, order_number: open.order.order_number, event_key: "review:packing:x", rule: "review", stage: "packing", decision: "flagged_review", facts: { reason: "confirmed", overdue_minutes: 60 }, actor: "system", created_at: ago(975) },
  ] : [];
  const timing: OrderTiming | null = open ? { attention: open.attention, sla: open.sla, now: NOW, events, state: live ? "on" : "not_migrated",
    upi: open.order.payment_method === "upi" && open.order.payment_status === "pending" ? { amount: Number(open.order.total), claimed_at: open.sla?.upi_claimed_at ?? (open.order.id === uid(3) ? ago(18) : null), reference: open.order.id === uid(3) ? "SAMPLEREF0001" : null, checked_at: null } : null } : null;

  const TABS = [{ value: "", label: "Needs attention", n: queue.length }, { value: "active", label: "In progress", n: all.length }, { value: "done", label: "Delivered", n: 2 }, { value: "cancelled_all", label: "Cancelled", n: 1 }, { value: "all", label: "All orders", n: all.length + finished.length }];

  return (
    <div className="theme-admin contents">
      <PortalTheme portal="admin" />
      <AdminShell user={{ name: "Sample Admin", email: "admin@example.test", role: "admin" }} userId={uid(1)} unread={0} counts={{ orders: all.length, requests: 0, payments: 1, wholesale: 0 }} push={{ configured: false, vapidPublicKey: "" }}>
        {loading ? <OrdersLoading /> : (
        <div className="motion-safe:animate-page-in">
          <OrdersHeader attention={queue.length} open={all.length} description="Sample orders for checking the layout. Orders that need you are at the top, each with its next step." />
          <OrderTabs value={tab ?? ""} className={tab === "active" ? "mb-1.5 md:mb-2" : "mb-3 md:mb-4"} items={TABS.map((t) => ({ value: t.value, label: t.label, count: t.n, href: q({ tab: t.value || null, stage: null, view: null }), urgent: t.value === "" }))} />
          {tab === "active" ? <StageChips value={stage} className="mb-2 md:mb-3" items={STAGES.map((x) => ({ value: x.value, label: x.label, count: x.statuses ? all.filter((r) => x.statuses!.includes(r.order.status)).length : all.length, href: q({ stage: x.value || null, view: null }) }))} /> : null}
          <TimingStatus state={live ? "on" : "not_migrated"} snapshot={snap} />
          <Suspense fallback={null}><ListToolbar app searchPlaceholder="Order number, customer name or phone" filters={[{ key: "method", label: "Payment method", options: [{ value: "cod", label: "Cash" }, { value: "upi", label: "UPI" }] }]} dateRange /></Suspense>

          {settings ? <div className="mb-4 max-w-md"><TimingPolicyPanel settings={POLICY_SETTINGS} /></div> : null}

          {tab ? <OrderList rows={listRows} viewHref={viewHref} selectedId={open?.order.id ?? null} empty={<EmptyBlock icon={SearchX} title="No orders match" description="Try another tab or stage, clear a filter chip, or search by a different order number or phone." />} />
            : groups.length === 0 ? <OrdersEmptyCard><EmptyBlock icon={CheckCircle2} title="Nothing needs you right now" description={`${all.length} open orders are moving on time. See In progress.`} /></OrdersEmptyCard>
            : <AttentionQueue groups={groups} viewHref={viewHref} selectedId={open?.order.id ?? null} />}
          <div className="sm:hidden"><OverlayClearance /></div>

          {open && timing ? (
            <Suspense fallback={null}>
              <QuickView title={`Order ${open.order.order_number}`} description={`Placed ${formatDateTime(open.order.created_at)}`} fullHref="#">
                <div className="space-y-5">
                  <OrderFacts t={tracking(open)} compact timing={timing} part="attention" />
                  <section aria-label="Next step" className="space-y-2 rounded-2xl border border-line bg-card p-3.5 shadow-card">
                    <p className="text-xs font-semibold text-ink-3">Actions for this order (sample buttons; the real panel runs the order&rsquo;s own actions)</p>
                    <div className="flex flex-wrap gap-2">{open.attention.next ? <Button size="sm">{open.attention.next.label}</Button> : null}{open.order.status === "ready_for_pickup" ? <span className="[&>button]:h-9 [&>button]:px-3 [&>button]:text-sm"><MarkDeliveredButton orderId={open.order.id} orderNumber={open.order.order_number} cod={open.order.payment_method === "cod"} total={Number(open.order.total)} /></span> : null}<Button size="sm" variant="outline" className="text-danger">Cancel order</Button></div>
                    <p className="text-xs text-ink-3">Cancel says: {stockAndRiderWords(null)} {refundWords(open.order)}</p>
                  </section>
                  <OrderFacts t={tracking(open)} compact timing={timing} part="status" />
                  <OrderFacts t={tracking(open)} compact timing={timing} part="details" />
                  <OverlayClearance />
                </div>
              </QuickView>
            </Suspense>
          ) : null}
        </div>
        )}
      </AdminShell>
    </div>
  );
}
