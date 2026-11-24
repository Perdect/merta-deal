import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, ShoppingBag, SearchX } from "lucide-react";
import { listOrders, countOrdersByTab, getOrderAdmin, getLiveRiders, spGet, spPage, PAGE_SIZE, type SP, type OrderFilters } from "@/lib/data/admin";
import { getOrderQueue, getOrderTiming, getSlaSnapshot, slaIds, withAttention, type QueueRow, type SlaRead } from "@/lib/data/order-sla";
import { GROUP_LABEL, minutesWords, type AttentionGroup } from "@/lib/orders/attention";
import { serverEnv } from "@/lib/env";
import { AdminPageHeader, DataTable, EmptyBlock, ListToolbar, ListPagination, QuickView, OrderStatusPill, PaymentStatusPill, paymentMethodLabel, StatusPill, rupees, LiveList, type Column } from "@/components/admin/kit";
import { OrderFacts } from "@/components/admin/order-summary";
import { OrderAdminActions } from "@/components/admin/order-actions";
import { OrderRowAction } from "@/components/admin/orders-sla/row-action";
import { ReasonPills, TimingStatus } from "@/components/admin/orders-sla/attention-ui";
import { PAYMENT_STATUS_OPTIONS, PAYMENT_METHOD_OPTIONS } from "@/components/admin/constants";
import { cn, formatDateTime, formatTime, minutesUntil, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Orders" };

/**
 * Five tabs. The first is the working queue (everything that needs a person, with why and the next
 * step); "In progress" is every open order, with the stages as chips underneath; Delivered and
 * Cancelled are the history; "All orders" is everything. Older links such as ?status=ready or
 * ?status=exceptions still open the same lists: they are the chips under In progress.
 */
const TABS = [
  { value: "", label: "Needs attention" },
  { value: "active", label: "In progress" },
  { value: "done", label: "Delivered" },
  { value: "cancelled_all", label: "Cancelled" },
  { value: "all", label: "All orders" },
];
/** Stages of an open order. `needs` marks the three lists only the database's timing (0062) can answer. */
const STAGES: { value: string; label: string; needs?: "sla" }[] = [
  { value: "active", label: "All open" },
  { value: "unaccepted", label: "New · not accepted" },
  { value: "packing", label: "Packing" },
  { value: "ready", label: "Packed · awaiting rider" },
  { value: "on_the_way", label: "On the way" },
  { value: "exceptions", label: "Exceptions" },
  { value: "delayed", label: "Delayed" },
  { value: "review", label: "Needs a decision", needs: "sla" },
  { value: "old", label: "Old · still open", needs: "sla" },
];
const STAGE_VALUES = STAGES.map((s) => s.value);
const TERMINAL = ["delivered", "completed", "cancelled", "rejected"];
const QUEUE_SHOWN = 100;

export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const status = spGet(sp, "status");
  const base: OrderFilters = { q: spGet(sp, "q"), payment: spGet(sp, "payment"), method: spGet(sp, "method"), from: spGet(sp, "from"), to: spGet(sp, "to"), late: spGet(sp, "late"), delivery: spGet(sp, "delivery") };
  const viewId = spGet(sp, "view");
  const validView = /^[0-9a-f-]{36}$/.test(viewId);
  const isQueue = status === "";
  const inProgress = STAGE_VALUES.includes(status);

  // The three timing lists are answered by ids from the database; "delayed" falls back to the promised time.
  const timed = status === "delayed" || status === "review" || status === "old" ? await slaIds(status) : null;
  const unavailable = (status === "review" || status === "old") && timed === null;
  const listFilters: OrderFilters = status === "all" ? base
    : status === "delayed" ? (timed ? { ...base, status: "active", ids: timed } : { ...base, status: "active", late: "1" })
    : status === "review" || status === "old" ? { ...base, status: "active", ids: timed ?? [] }
    : { ...base, status };

  const [queue, list, counts, view, riders, snapshot] = await Promise.all([
    getOrderQueue(base),
    isQueue ? Promise.resolve(null) : listOrders({ ...listFilters, page: spPage(sp) }),
    countOrdersByTab(base, ["active", "done", "cancelled_all", "", ...(inProgress ? ["unaccepted", "packing", "ready", "on_the_way", "exceptions"] : [])]),
    validView ? getOrderAdmin(viewId) : Promise.resolve(null),
    validView ? getLiveRiders() : Promise.resolve([]),
    getSlaSnapshot(),
  ]);
  const listed = list ? await withAttention(list.items) : null;
  const viewTiming = view ? await getOrderTiming(view) : null;

  // Counts for the timing chips come from the same snapshot the lists use; without it only "Delayed" has a fallback.
  const chipCount: Record<string, number | null> = { ...counts, active: counts.active ?? null, delayed: null, review: null, old: null };
  if (inProgress) {
    const [delayed, review, old] = await Promise.all([
      snapshot.state === "on" ? countOrdersByTab({ ...base, ids: snapshot.snapshot.orders.filter((o) => o.is_late).map((o) => o.id) }, ["active"]) : countOrdersByTab({ ...base, late: "1" }, ["active"]),
      snapshot.state === "on" ? countOrdersByTab({ ...base, ids: snapshot.snapshot.orders.filter((o) => o.review_at).map((o) => o.id) }, ["active"]) : Promise.resolve(null),
      snapshot.state === "on" ? countOrdersByTab({ ...base, ids: snapshot.snapshot.orders.filter((o) => o.is_stale).map((o) => o.id) }, ["active"]) : Promise.resolve(null),
    ]);
    chipCount.delayed = delayed.active ?? null; chipCount.review = review?.active ?? null; chipCount.old = old?.active ?? null;
  }

  const { razorpayKeyId, razorpayKeySecret, serviceRoleKey } = serverEnv();
  const query = (patch: Record<string, string | null>) => { const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" && v && k !== "page" ? [[k, v]] : []))); for (const [k, v] of Object.entries(patch)) { if (v == null) q.delete(k); else q.set(k, v); } return q; };
  const viewHref = (id: string) => { const q = query({ view: id, do: null }); return `/admin/orders?${q}`; };
  const stageHref = (value: string) => { const q = query({ status: value || null, view: null, do: null }).toString(); return q ? `/admin/orders?${q}` : "/admin/orders"; };
  const filtered = Boolean(base.q || base.payment || base.method || base.from || base.to || base.late || base.delivery);
  const tabValue = isQueue ? "" : inProgress ? "active" : status;
  const tabIsKnown = TABS.some((t) => t.value === tabValue);
  const tabCounts: Record<string, number | null> = { "": queue.ok ? queue.rows.length : null, active: counts.active ?? null, done: counts.done ?? null, cancelled_all: counts.cancelled_all ?? null, all: counts[""] ?? null };

  const columns = (why: boolean): Column<QueueRow>[] => [
    { key: "order", header: "Order", render: ({ order: o, attention: a }) => {
      const name = (o.address_snapshot as { full_name?: string } | null)?.full_name ?? o.customer?.full_name ?? null;
      const pills = a.reasons.filter((r) => r.kind !== "late" && r.kind !== "new");
      const top = a.reasons.find((r) => r.kind !== "new") ?? a.reasons[0];
      return (
        <span className="block min-w-0 @max-lg:max-w-full">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <Link href={viewHref(o.id)} scroll={false} className="font-medium text-ink hover:text-brand-700 hover:underline pointer-coarse:-my-3 pointer-coarse:py-3">{o.order_number}</Link>
            <ReasonPills reasons={pills} max={2} />
          </span>
          <span className="block truncate text-xs text-ink-3">{[name, o.short_code ? `Code ${o.short_code}` : null, `${o.item_count} ${o.item_count === 1 ? "item" : "items"}`].filter(Boolean).join(" · ")}</span>
          {why && top ? <span className="mt-0.5 block max-w-prose text-xs text-ink-2 @lg:line-clamp-2">{top.why}</span> : null}
        </span>
      );
    } },
    { key: "status", width: "150px", header: "Status", render: ({ order: o, attention: a }) => (
      <span className="flex flex-col items-start gap-1 @max-lg:items-end">
        <OrderStatusPill status={o.status} />
        {a.lateMinutes != null ? <StatusPill tone="red">{minutesWords(a.lateMinutes)} late</StatusPill> : a.onHold ? <StatusPill tone="neutral">Scheduled · not due yet</StatusPill> : null}
      </span>
    ) },
    { key: "paystatus", width: "170px", header: "Payment", render: ({ order: o }) => <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 @max-lg:justify-end"><span className="text-xs text-ink-2">{paymentMethodLabel(o.payment_method)}</span><PaymentStatusPill status={o.payment_status} /></span> },
    { key: "promised", width: "120px", header: "Promised", hideBelow: "lg", render: ({ order: o, attention: a }) => {
      if (TERMINAL.includes(o.status)) return <span className="whitespace-nowrap text-xs text-ink-3">{o.delivered_at ? `Delivered ${formatDateTime(o.delivered_at)}` : "—"}</span>;
      if (!o.promised_at) return <span className="text-xs text-ink-4">No promise time</span>;
      const eta = minutesUntil(o.promised_at);
      const far = eta != null && Math.abs(eta) > 12 * 60;
      return <span className="whitespace-nowrap text-xs tabular text-ink-2">{far ? formatDateTime(o.promised_at) : formatTime(o.promised_at)}{a.lateMinutes == null && eta != null && eta >= 0 && !far ? <span className="block text-ink-3">{eta === 0 ? "due now" : `${minutesWords(eta)} left`}</span> : null}</span>;
    } },
    { key: "total", width: "110px", header: "Total", align: "right", render: ({ order: o }) => <span className="font-semibold tabular">{rupees(o.total)}</span> },
    { key: "placed", width: "110px", header: "Placed", hideBelow: "xl", render: ({ order: o }) => <span className="whitespace-nowrap text-xs text-ink-3" title={formatDateTime(o.created_at)}>{timeAgo(o.created_at)}{o.delivery_type !== "standard" ? <span className="block capitalize">{o.delivery_type}</span> : null}</span> },
    { key: "act", width: "190px", header: <span className="sr-only">Next step</span>, align: "right", render: ({ order: o, attention: a }) => <OrderRowAction orderId={o.id} orderNumber={o.order_number} step={a.next} viewHref={viewHref(o.id)} /> },
  ];

  const groups = (["decide", "delivery", "payment", "late", "new"] as AttentionGroup[])
    .map((g) => ({ key: g, label: GROUP_LABEL[g], rows: queue.rows.slice(0, QUEUE_SHOWN).filter((r) => r.group === g) }))
    .filter((g) => g.rows.length);

  return (
    <>
      <AdminPageHeader title="Orders" description="What needs you comes first, with the reason and the next step on each order. New orders and changes appear on their own."
        actions={<LiveList topic="admin-orders" tables={[{ table: "orders" }, { table: "delivery_assignments" }]} />} />

      {/* Links rather than the kit's StatusTabs: a stage chosen below keeps "In progress" selected. */}
      <nav aria-label="Order lists" className={cn("flex gap-1 overflow-x-auto border-b border-line no-scrollbar", inProgress ? "mb-2" : "mb-4")}>
        {TABS.map((t) => {
          const on = t.value === tabValue; const n = tabCounts[t.value];
          return (
            <Link key={t.value || "queue"} href={stageHref(t.value)} scroll={false} aria-current={on ? "page" : undefined}
              className={cn("-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600 pointer-coarse:min-h-11", on ? "border-brand-600 font-semibold text-brand-800" : "border-transparent font-medium text-ink-3 hover:border-line-2 hover:text-ink")}>
              {t.label}
              {typeof n === "number" ? <span className={cn("min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-[18px] tabular", on ? "bg-brand-600 text-white" : t.value === "" && n > 0 ? "bg-danger-50 text-danger" : "bg-surface-2 text-ink-3")}>{n}</span> : null}
            </Link>
          );
        })}
      </nav>
      {inProgress ? (
        <nav aria-label="Stage" className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
          {STAGES.filter((s) => !(s.needs === "sla" && snapshot.state !== "on") || s.value === status).map((s) => {
            const on = s.value === status; const n = chipCount[s.value];
            return (
              <Link key={s.value} href={stageHref(s.value)} scroll={false} aria-current={on ? "page" : undefined}
                className={cn("tap inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-brand-600 pointer-coarse:h-11", on ? "border-brand-600 bg-brand-50 text-brand-800" : "border-line-2 bg-card text-ink-2 hover:bg-surface-2")}>
                {s.label}{typeof n === "number" ? <span className={cn("tabular", on ? "text-brand-700" : "text-ink-3")}>{n}</span> : null}
              </Link>
            );
          })}
        </nav>
      ) : null}
      {!tabIsKnown ? <p className="-mt-1 mb-3 text-xs text-ink-3">Showing status: <span className="font-medium text-ink">{status.replace(/_/g, " ")}</span></p> : null}

      <SlaLine sla={snapshot} show={isQueue || inProgress} />
      {status === "delayed" && snapshot.state !== "on" ? <p className="mb-3 text-xs text-ink-3">Showing open orders past their promised time.</p> : null}
      {unavailable ? <p className="mb-3 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink-3">This list needs order timing, which is not switched on yet (database migration 0062).</p> : null}

      <ListToolbar searchPlaceholder="Order number, customer name or phone" dateRange={{ label: "Placed between (IST)" }} filters={[
        { key: "payment", label: "Payment status", options: PAYMENT_STATUS_OPTIONS },
        { key: "method", label: "Payment method", options: PAYMENT_METHOD_OPTIONS },
        { key: "delivery", label: "Delivery type", options: [{ value: "standard", label: "Standard" }, { value: "express", label: "Express" }, { value: "scheduled", label: "Scheduled" }] },
        { key: "late", label: "Timing", options: [{ value: "1", label: "Past promised time" }] },
      ]} />

      {isQueue ? (
        <>
          {!queue.ok ? <p className="mb-3 rounded-lg border border-warning/40 bg-warning-50 px-3 py-2 text-xs text-ink-2" role="alert">Couldn&rsquo;t load the open orders, so this queue may be incomplete. Reload the page.</p> : null}
          {groups.length === 0 ? (
            <div className="rounded-xl border border-line bg-card shadow-card">
              {filtered
                ? <EmptyBlock icon={SearchX} title="Nothing needs attention in this search" description="Clear the search or a filter chip to see the whole queue." />
                : <EmptyBlock icon={CheckCircle2} title="Nothing needs you right now" description={queue.open ? `${queue.open} open ${queue.open === 1 ? "order is" : "orders are"} moving on time. See In progress.` : "There are no open orders. New ones appear here the moment a customer checks out."} />}
            </div>
          ) : groups.map((g) => (
            <section key={g.key} aria-label={g.label} className="mb-4">
              <h2 className="mb-1.5 flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-3">{g.label}<span className="rounded-full bg-surface-2 px-1.5 text-[11px] leading-[18px] tabular text-ink-2">{g.rows.length}</span></h2>
              <DataTable caption={g.label} rows={g.rows} rowKey={(r) => r.order.id} selectedKey={validView ? viewId : null} maxHeight={null} columns={columns(true)} />
            </section>
          ))}
          {queue.rows.length > QUEUE_SHOWN ? <p className="text-xs text-ink-3">Showing the {QUEUE_SHOWN} most urgent of {queue.rows.length}. The rest are under In progress.</p> : null}
          {queue.truncated ? <p className="text-xs text-ink-3">More than {queue.open} orders are open; this queue reads the oldest {queue.open}.</p> : null}
        </>
      ) : (
        <>
          <DataTable caption="Orders" rows={listed?.rows ?? []} rowKey={(r) => r.order.id} selectedKey={validView ? viewId : null}
            empty={filtered || status !== "all"
              ? <EmptyBlock icon={SearchX} title="No orders match" description="Try another tab or stage, clear a filter chip, or search by a different order number or phone." />
              : <EmptyBlock icon={ShoppingBag} title="No orders yet" description="Orders appear here the moment a customer checks out." />}
            columns={columns(false)} />
          <ListPagination page={list?.page ?? 1} pageSize={list?.pageSize ?? PAGE_SIZE} total={list?.total ?? 0} />
        </>
      )}

      {validView ? (
        view && viewTiming ? (
          <QuickView title={`Order ${view.order.order_number}`} description={`Placed ${formatDateTime(view.order.created_at)}`} fullHref={`/admin/orders/${view.order.id}`}
            footer={<OrderAdminActions tracking={view} riders={riders} razorpayConfigured={Boolean(razorpayKeyId && razorpayKeySecret && serviceRoleKey)} compact flagged={Boolean(viewTiming.sla?.review_at)} openAssign={spGet(sp, "do") === "assign"} />}>
            <OrderFacts t={view} compact timing={viewTiming} />
          </QuickView>
        ) : (
          <QuickView title="Order not found"><EmptyBlock title="This order could not be loaded" description="It may have been removed, or you may not have access." /></QuickView>
        )
      ) : null}
    </>
  );
}

/** One line about the timing checks themselves, only on the working lists and only when there is something to say. */
function SlaLine({ sla, show }: { sla: SlaRead; show: boolean }) {
  if (!show) return null;
  return <TimingStatus state={sla.state} snapshot={sla.state === "on" ? sla.snapshot : undefined} message={sla.state === "error" ? sla.message : undefined} />;
}
