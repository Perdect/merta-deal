import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin/kit/shell";
import { PortalTheme } from "@/components/shared/portal-theme";
import { AdminPageHeader } from "@/components/admin/kit";
import { DashboardTop, type DashboardTopModel } from "@/components/admin/dashboard/top";
import type { OrderTask } from "@/lib/orders/task";

/**
 * Development only (404 in production): the top of the admin dashboard with made-up data, so the layout
 * can be checked without a staff sign-in. `?state=quiet` (nothing to do), `busy` (8 late orders and a
 * rider gap), `failed` (reads that did not answer). Phone view: open it at 375 px.
 * Nothing here reads or writes the database; the order buttons link to sample ids.
 */
const task = (n: number, t: Partial<OrderTask>): OrderTask => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, orderNumber: `MD00000001${String(n).padStart(2, "0")}`, tone: "red",
  headline: "Packing 40 min late", why: null, customer: `Sample customer ${String.fromCharCode(64 + n)}`, area: ["Station Road", "Kalyan Nagar", "Sadar Bazar", "PIN 341510"][n % 4],
  when: `placed ${n * 7} min ago`, total: 200 + n * 113, payment: n % 3 ? "Cash" : "UPI", step: { key: "ready", label: "Packed · call rider", direct: true }, ...t,
});

const BUSY: OrderTask[] = [
  task(1, { headline: "Needs a decision · packing 2 d late", step: { key: "review", label: "Review", direct: false } }),
  task(2, { headline: "Delivery failed · the bag is back at the shop", step: { key: "open", label: "Open", direct: false } }),
  task(3, { headline: "Delivery 35 min late", step: { key: "call_rider", label: "Call rider", direct: false, phone: "+910000000000" } }),
  task(4, { headline: "Packing 25 min late" }),
  task(5, { headline: "Packed, but no rider was found", step: { key: "assign", label: "Assign rider", direct: false } }),
  task(6, { tone: "amber", headline: "Customer says they paid by UPI · check the bank", step: { key: "confirm_upi", label: "Confirm UPI", direct: false } }),
  task(7, { headline: "Packing 12 min late" }),
  task(8, { tone: "neutral", headline: "New order · accept it", step: { key: "accept", label: "Accept", direct: true } }),
];

const stages = (c: number[]) => ["New", "Confirmed", "Packing", "Packed", "Rider assigned", "On the way"].map((label, i) => ({ key: label, label, href: "#", count: c[i] }));
const worth = (out: number | null, low: number | null, tickets: number | null): DashboardTopModel["worth"] => [
  { label: "Stock", items: [{ key: "out", href: "#", label: "Out of stock", count: out, icon: "out", tone: "red" }, { key: "low", href: "#", label: "Low on stock", count: low, icon: "low", tone: "amber" }] },
  { label: "Customer care", items: [{ key: "tickets", href: "#", label: "Open support tickets", count: tickets, icon: "ticket", tone: "amber" }, { key: "reviews", href: "#", label: "Reviews to moderate", count: 2, icon: "review" }] },
  { label: "Riders", items: [{ key: "offers", href: "#", label: "Offers timed out or declined", count: 3, icon: "offers", tone: "amber" }] },
  { label: "Payments", items: [{ key: "upi", href: "#", label: "UPI taken by riders to confirm", count: 1, icon: "upi", tone: "amber" }] },
];

const MODELS: Record<string, DashboardTopModel> = {
  quiet: {
    doNow: { ok: true, tasks: [], total: 0, truncated: false }, shop: [],
    live: { ok: true, stages: stages([0, 0, 0, 0, 0, 1]), ridersOnline: 2, upiToConfirm: 0, newRequests: 0 },
    today: { ok: true, orders: 6, sales: 2140, ordersYesterday: 5, salesYesterday: 1980, onTheWay: 1, deliveredToday: 5, avgDeliveryMinutes: 27 },
    worth: worth(0, 0, 0).map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, count: 0 })) })),
  },
  busy: {
    doNow: { ok: true, tasks: BUSY, total: BUSY.length, truncated: false },
    shop: [{ key: "no-rider", href: "#", icon: "noRider", tone: "red", count: 2, label: "No rider is online", detail: "2 packed orders are waiting and nobody can take them" },
      { key: "refunds", href: "#", icon: "refund", tone: "red", count: 1, label: "A refund is owed to a customer", detail: "₹412.00 in total" }],
    live: { ok: true, stages: stages([1, 2, 3, 2, 0, 2]), ridersOnline: 0, upiToConfirm: 1, newRequests: 1 },
    today: { ok: true, orders: 23, sales: 9840, ordersYesterday: null, salesYesterday: null, onTheWay: 2, deliveredToday: 11, avgDeliveryMinutes: 41 },
    worth: worth(1, 4, 1),
  },
  failed: {
    doNow: { ok: false, tasks: BUSY.slice(0, 2), total: 2, truncated: false },
    shop: [{ key: "dispatch", href: "#", label: "Rider availability", count: null, tone: "amber", icon: "rider" }],
    live: { ok: false, stages: [], ridersOnline: 0, upiToConfirm: 0, newRequests: 0 },
    today: { ok: false, orders: 0, sales: 0, ordersYesterday: null, salesYesterday: null, onTheWay: 0, deliveredToday: 0, avgDeliveryMinutes: null },
    worth: worth(null, null, null),
  },
};

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state = "busy" } = await searchParams;
  const model = MODELS[state] ?? MODELS.busy;
  return (
    <div className="theme-admin contents">
      <PortalTheme portal="admin" />
      <AdminShell user={{ name: "Sample Admin", email: "admin@example.test", role: "admin" }} userId="00000000-0000-4000-8000-000000000000" unread={3} counts={{ orders: model.doNow.total, requests: 1, payments: 0, wholesale: 0 }} push={{ configured: false, vapidPublicKey: "" }}>
        <p className="mb-3 flex flex-wrap gap-2 text-xs text-ink-3">Preview · {["quiet", "busy", "failed"].map((s) => <a key={s} href={`?state=${s}`} className={s === state ? "font-bold text-brand-700" : "underline"}>{s}</a>)}</p>
        <AdminPageHeader title="Dashboard" description="What needs you, what is moving, and how today is going. Times are IST." />
        <DashboardTop model={model} viewHref={() => "#"} />
      </AdminShell>
    </div>
  );
}
