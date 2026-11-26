import type { Metadata } from "next";
import Link from "next/link";
import { PackageCheck, ShoppingBag } from "lucide-react";
import { getAttentionItems, spGet, type SP } from "@/lib/data/admin";
import { getToday, getUpiWaiting, getDispatchAlerts, getStockAlerts, getPeriod, getRecentOrders, getLiveCounts, loaded, pctChange, ACTIVE_STATUSES, RANGE_OPTIONS, type RangeKey } from "@/lib/data/admin-dashboard";
import { AdminPageHeader, LiveList, Panel, DataTable, CellStack, RowLink, EmptyBlock, TrendChart, BreakdownBar, RangePicker, OrderStatusPill, PaymentStatusPill, paymentMethodLabel, ORDER_STATUS_COLOR, rupees } from "@/components/admin/kit";
import { dayLabel } from "@/components/admin/bar-chart";
import { ORDER_STATUS_META, type OrderStatus } from "@/lib/order-status";
import { getOrderQueue } from "@/lib/data/order-sla";
import { queueRowTask } from "@/components/admin/orders-sla/attention-ui";
import { DashboardTop, type DashboardTopModel, type ShopTask } from "@/components/admin/dashboard/top";
import { formatINR, formatNumber, formatDateTime, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const rangeKey = (RANGE_OPTIONS.some((r) => r.value === spGet(sp, "range")) ? spGet(sp, "range") : "14d") as RangeKey;
  // Every read runs together; a failed read becomes "couldn't load" for its own line, never a zero.
  const [today, attentionR, upi, dispatchR, stockR, period, recent, live, queue] = await Promise.all([
    loaded(getToday()), loaded(getAttentionItems()), getUpiWaiting(), loaded(getDispatchAlerts()), loaded(getStockAlerts()),
    getPeriod(rangeKey), getRecentOrders(8), loaded(getLiveCounts()), getOrderQueue({}),
  ]);
  const r = period.report; const p = period.previous;
  const prevLabel = `vs. previous ${RANGE_OPTIONS.find((o) => o.value === rangeKey)?.label}`;

  // 1. Do this now: the Orders screen's own queue, so each order is listed once with its one next step.
  const tasks = queue.rows.map(queueRowTask);
  const shop: ShopTask[] = [];
  if (!dispatchR.ok) shop.push({ key: "dispatch", href: "/admin/riders", label: "Rider availability", count: null, tone: "amber", icon: "rider" });
  else if (dispatchR.data.packed && dispatchR.data.online === 0) shop.push({ key: "no-rider", href: "/admin/riders", icon: "noRider", tone: "red", count: dispatchR.data.packed,
    label: "No rider is online", detail: `${dispatchR.data.packed} packed ${dispatchR.data.packed === 1 ? "order is" : "orders are"} waiting and nobody can take ${dispatchR.data.packed === 1 ? "it" : "them"}` });
  else if (dispatchR.data.packed && dispatchR.data.free === 0) shop.push({ key: "riders-busy", href: "/admin/riders", icon: "rider", tone: "amber", count: dispatchR.data.packed,
    label: "Every rider online is busy", detail: `${dispatchR.data.packed} packed ${dispatchR.data.packed === 1 ? "order is" : "orders are"} waiting for a free rider` });
  if (!attentionR.ok) shop.push({ key: "refunds", href: "/admin/payments?tab=refunds", label: "Refunds to issue", count: null, tone: "amber", icon: "refund" });
  else if (attentionR.data.refundsPending.length) {
    const owed = attentionR.data.refundsPending.reduce((a, x) => a + Number(x.amount) - Number(x.refund_amount), 0);
    shop.push({ key: "refunds", href: "/admin/payments?tab=refunds", icon: "refund", tone: "red", count: attentionR.data.refundsPending.length,
      label: `${attentionR.data.refundsPending.length === 1 ? "A refund is" : `${attentionR.data.refundsPending.length} refunds are`} owed to customers`, detail: `${formatINR(owed)} in total` });
  }

  const liveOk = live.ok;
  const STAGES: Record<(typeof ACTIVE_STATUSES)[number], string> = { placed: "New", confirmed: "Confirmed", preparing: "Packing", ready_for_pickup: "Packed", rider_assigned: "Rider assigned", out_for_delivery: "On the way" };
  const model: DashboardTopModel = {
    doNow: { ok: queue.ok, tasks, total: tasks.length, truncated: queue.truncated },
    shop,
    live: liveOk
      ? { ok: true, stages: ACTIVE_STATUSES.map((st) => ({ key: st, label: STAGES[st], href: `/admin/orders?status=${st}`, count: live.data.byStatus[st] })), ridersOnline: live.data.onlineRiders, upiToConfirm: live.data.upiToConfirm, newRequests: live.data.newRequests }
      : { ok: false, stages: [], ridersOnline: 0, upiToConfirm: 0, newRequests: 0 },
    today: today.ok
      ? { ok: true, orders: today.data.orders, sales: today.data.sales, ordersYesterday: today.data.ordersSameTimeYesterday, salesYesterday: today.data.salesSameTimeYesterday, onTheWay: today.data.activeDeliveries, deliveredToday: today.data.deliveredToday, avgDeliveryMinutes: today.data.avgDeliveryMinutes }
      : { ok: false, orders: 0, sales: 0, ordersYesterday: null, salesYesterday: null, onTheWay: 0, deliveredToday: 0, avgDeliveryMinutes: null },
    worth: [
      { label: "Stock", items: stockR.ok
        ? [{ key: "out", href: "/admin/inventory?filter=out", label: "Out of stock", count: stockR.data.out, icon: "out", tone: "red" }, { key: "low", href: "/admin/inventory?filter=low", label: "Low on stock", count: stockR.data.low, icon: "low", tone: "amber" }]
        : [{ key: "stock", href: "/admin/inventory", label: "Stock levels", count: null, icon: "low" }] },
      { label: "Customer care", items: attentionR.ok
        ? [{ key: "tickets", href: "/admin/support?status=open_all", label: "Open support tickets", count: attentionR.data.openTickets.length, icon: "ticket", tone: "amber" }, { key: "reviews", href: "/admin/reviews", label: "Reviews to moderate", count: attentionR.data.pendingReviews, icon: "review" }]
        : [{ key: "care", href: "/admin/support", label: "Tickets and reviews", count: null, icon: "ticket" }] },
      { label: "Riders", items: dispatchR.ok
        ? [{ key: "offers", href: "/admin/orders?status=ready", label: "Offers timed out or declined", count: dispatchR.data.timedOut + dispatchR.data.declined, icon: "offers", tone: "amber" }]
        : [{ key: "offers", href: "/admin/riders", label: "Rider offers", count: null, icon: "offers" }] },
      { label: "Payments", items: [{ key: "upi-riders", href: "/admin/payments", label: "UPI taken by riders to confirm", count: upi.rider === null ? null : upi.rider.length, icon: "upi", tone: "amber" }] },
    ],
  };

  const statusItems = (Object.keys(ORDER_STATUS_META) as OrderStatus[])
    .map((s) => ({ label: ORDER_STATUS_META[s].label, value: period.statusCounts[s] ?? 0, color: ORDER_STATUS_COLOR[s], href: `/admin/orders?status=${s}&from=${period.start}&to=${period.end}` }))
    .filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const statusTotal = statusItems.reduce((a, i) => a + i.value, 0);

  return (
    <>
      {/* The dashboard reads a lot, so its fallback poll and safety reconcile are slower than a list's. */}
      <AdminPageHeader title="Dashboard" description="What needs you, what is moving, and how today is going. Times are IST." actions={<><LiveList topic="admin-dashboard" tables={[{ table: "orders" }, { table: "delivery_assignments" }]} pollMs={60_000} reconcileMs={180_000} /><Link href="/admin/orders" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-sm font-semibold text-white hover:bg-brand-700 pointer-coarse:h-11"><ShoppingBag className="h-4 w-4" aria-hidden />Orders</Link></>} />

      <DashboardTop model={model} />

      <h2 className="mb-3 mt-8 font-display text-base font-bold text-ink">Trends</h2>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Sales and orders" description={`${period.label} · ${dayLabel(period.start)} to ${dayLabel(period.end)}`}
          actions={<RangePicker value={rangeKey} options={RANGE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />}>
          {r ? (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Total label="Sales" value={formatINR(Math.round(Number(r.gmv)))} change={pctChange(Number(r.gmv), p ? Number(p.gmv) : null)} prevLabel={prevLabel} hasPrev={Boolean(p)} />
                <Total label="Orders" value={formatNumber(r.orders)} change={pctChange(r.orders, p?.orders)} prevLabel={prevLabel} hasPrev={Boolean(p)} />
                <Total label="Avg order value" value={formatINR(Math.round(Number(r.avg_order_value)))} change={pctChange(Number(r.avg_order_value), p ? Number(p.avg_order_value) : null)} prevLabel={prevLabel} hasPrev={Boolean(p)} />
                <Total label="Cancelled" value={formatNumber(r.cancelled)} change={pctChange(r.cancelled, p?.cancelled)} prevLabel={prevLabel} goodWhenUp={false} hasPrev={Boolean(p)} />
              </div>
              <TrendChart points={period.daily.map((d) => ({ label: dayLabel(d.day), orders: d.orders, sales: d.sales }))} />
              {!p ? <p className="mt-2 text-xs text-ink-4">No comparison shown: the previous {RANGE_OPTIONS.find((o) => o.value === rangeKey)?.label} had no orders.</p> : null}
            </>
          ) : <EmptyBlock title="Couldn't load the trend" description="The report function did not respond. Reload to try again." action={<a href={`/admin?range=${rangeKey}`} className="inline-flex h-9 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white">Retry</a>} />}
        </Panel>

        <Panel title="Order status" description={`${period.label}, by status at the time of viewing`}>
          {statusTotal ? <BreakdownBar items={statusItems} total={statusTotal} /> : <EmptyBlock icon={ShoppingBag} title="No orders in this period" />}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Recent orders" description="Latest 8, all statuses" flush actions={<Link href="/admin/orders" className="text-sm font-semibold text-brand-700 hover:underline">View all</Link>}>
          <DataTable caption="Recent orders" maxHeight={null} className="rounded-none border-0 border-t shadow-none" rows={recent} rowKey={(o) => o.id}
            empty={<EmptyBlock icon={ShoppingBag} title="No orders yet" />}
            columns={[
              { key: "order", header: "Order", render: (o) => <CellStack primary={o.order_number} secondary={o.address_snapshot?.full_name ?? "Customer"} href={`/admin/orders?view=${o.id}`} /> },
              { key: "status", header: "Status", render: (o) => <OrderStatusPill status={o.status} /> },
              { key: "payment", header: "Payment", hideBelow: "md", render: (o) => <span className="flex items-center gap-2"><span className="text-xs text-ink-2">{paymentMethodLabel(o.payment_method)}</span><PaymentStatusPill status={o.payment_status} /></span> },
              { key: "total", header: "Total", align: "right", render: (o) => <span className="font-semibold tabular">{rupees(o.total)}</span> },
              { key: "placed", header: "Placed", hideBelow: "sm", render: (o) => <span className="whitespace-nowrap text-xs text-ink-3" title={formatDateTime(o.created_at)}>{timeAgo(o.created_at)}</span> },
              { key: "view", header: <span className="sr-only">Actions</span>, align: "right", hideBelow: "sm", render: (o) => <RowLink href={`/admin/orders?view=${o.id}`} label={`View order ${o.order_number}`} /> },
            ]} />
        </Panel>

        <Panel title="Top products" description={`${period.label} · by sales`} flush>
          {r && r.top_products.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {r.top_products.slice(0, 5).map((t, i) => (
                <li key={t.product_id} className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5">
                  <span className="w-5 text-xs font-semibold tabular text-ink-4">{i + 1}</span>
                  <Link href={`/admin/products/${t.product_id}`} className="min-w-0 flex-1 truncate font-medium text-ink hover:underline">{t.name}</Link>
                  <span className="hidden text-xs text-ink-3 sm:inline">{formatNumber(t.quantity)} sold</span>
                  <span className="w-24 text-right font-semibold tabular text-ink">{formatINR(Math.round(Number(t.revenue)))}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyBlock icon={PackageCheck} title="No sales in this period yet" />}
        </Panel>
      </div>

      <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-4"><PackageCheck className="h-3.5 w-3.5" aria-hidden />Figures come straight from orders; nothing here is estimated.</p>
    </>
  );
}

function Total({ label, value, change, prevLabel, goodWhenUp = true, hasPrev }: { label: string; value: string; change: number | null; prevLabel: string; goodWhenUp?: boolean; hasPrev: boolean }) {
  const good = change == null ? null : goodWhenUp ? change >= 0 : change <= 0;
  return (
    <div className="rounded-xl bg-surface px-3 py-2.5">
      <p className="text-xs text-ink-3">{label}</p>
      <p className="mt-0.5 font-display text-lg font-bold tabular text-ink">{value}</p>
      {change != null ? <p className={good ? "text-[11px] font-medium text-success" : "text-[11px] font-medium text-danger"} title={prevLabel}>{change >= 0 ? "Up" : "Down"} {Math.abs(change)}% <span className="font-normal text-ink-4">{prevLabel}</span></p> : <p className="text-[11px] text-ink-4">{hasPrev ? "Zero in the previous period" : "No earlier data"}</p>}
    </div>
  );
}
