import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bike } from "lucide-react";
import { getOrderAdmin, getOrderAssignments, getLiveRiders, adminRpc } from "@/lib/data/admin";
import { getOrderTiming } from "@/lib/data/order-sla";
import { PackingPanel } from "@/components/admin/scan/packing-panel";
import type { ScanOrder } from "@/lib/scan/types";
import { serverEnv } from "@/lib/env";
import { OrderAdminActions } from "@/components/admin/order-actions";
import { OrderFacts, type AddressSnapshot } from "@/components/admin/order-summary";
import { OrderLiveMap } from "@/components/admin/order-live-map";
import { AdminPageHeader, Panel, StatusText } from "@/components/admin/kit";
import { formatINR, formatDateTime, formatTime } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { AcceptControl } from "@/components/admin/alerts/accept-control";
import { ItemExceptions } from "@/components/admin/alerts/item-exceptions";
import { DeliveryProofPanel } from "@/components/admin/dispatch/delivery-proof-panel";

export const metadata: Metadata = { title: "Order" };

export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [t, assignments, riders, scan, accepted, photoSetting] = await Promise.all([getOrderAdmin(id), getOrderAssignments(id), getLiveRiders(), adminRpc<ScanOrder>("scan_order_detail", { p_order_id: id }),
    (await createClient()).from("orders").select("accepted_at, accepted_by_name").eq("id", id).maybeSingle(),
    (await createClient()).from("settings").select("value").eq("key", "delivery_photo_required").maybeSingle()]);
  if (!t) notFound();
  const photoRequired = photoSetting.data?.value === true;
  const timing = await getOrderTiming(t);
  const o = t.order;
  const addr = o.address_snapshot as unknown as AddressSnapshot;
  const live = t.assignment && ["accepted", "picked_up"].includes(t.assignment.status);
  const { razorpayKeyId, razorpayKeySecret, serviceRoleKey } = serverEnv();

  const packing = scan.data && ["confirmed", "preparing"].includes(o.status) ? scan.data : null;
  // Same calendar day in India (the server's clock is UTC): then the time alone is enough.
  const istDay = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  const today = istDay(new Date(o.created_at)) === istDay(new Date());

  return (
    <>
      <AdminPageHeader back="/admin/orders" title={`Order ${o.order_number}`}
        description={`Placed ${today ? formatTime(o.created_at) : formatDateTime(o.created_at)}${o.short_code ? ` · pickup code ${o.short_code}` : ""}`}
        actions={o.status === "placed" ? <AcceptControl orderId={o.id} status={o.status} acceptedAt={accepted.data?.accepted_at ?? null} acceptedByName={accepted.data?.accepted_by_name ?? null} /> : null} />

      {/* Phone: status → what to do now → the details. Wide screens: the actions stay in a sticky right column. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 lg:col-start-1"><OrderFacts t={t} timing={timing} part="status" /></div>

        <aside className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-6 lg:row-start-1 lg:self-start">
          <Panel title="Next step">
            <OrderAdminActions tracking={t} riders={riders} razorpayConfigured={Boolean(razorpayKeyId && razorpayKeySecret && serviceRoleKey)} flagged={Boolean(timing.sla?.review_at)} />
          </Panel>
        </aside>

        {packing ? <div className="min-w-0 space-y-4 lg:col-start-1"><PackingPanel order={packing} /><ItemExceptions orderId={o.id} status={o.status} lines={packing.lines} /></div> : null}

        {(live || o.status === "ready_for_pickup") ? (
          <div className="min-w-0 lg:col-start-1">
            <Panel title="Live location" description={live ? "Rider, shop and customer. The rider's pin moves as their phone reports; the line under the map says how old the last GPS fix is." : "Shop and customer; the rider shows once assigned"} flush>
              <div className="overflow-hidden rounded-b-xl border-t border-line">
                {/* Keyed by the delivery: after a reassignment the map starts again with the new rider's own fixes. */}
                <OrderLiveMap key={t.assignment?.id ?? "none"} assignmentId={live ? t.assignment!.id : null} riderOn={Boolean(live)} store={t.pickup.lat != null && t.pickup.lng != null ? { lat: t.pickup.lat, lng: t.pickup.lng, name: t.pickup.name } : null} customer={addr.lat && addr.lng ? { lat: addr.lat, lng: addr.lng } : null} initial={live ? t.assignment!.last_location : null} />
              </div>
            </Panel>
          </div>
        ) : null}

        <div className="min-w-0 lg:col-start-1"><Panel><OrderFacts t={t} timing={timing} part="details" /></Panel></div>

        {assignments.length ? <div className="min-w-0 lg:col-start-1 empty:hidden"><DeliveryProofPanel orderId={o.id} status={o.status} required={photoRequired} /></div> : null}

        {assignments.length ? (
          <div className="min-w-0 lg:col-start-1">
            <details className="group rounded-xl border border-line bg-card shadow-card">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-semibold text-ink sm:px-5">
                <Bike className="h-4 w-4 text-ink-3" aria-hidden />Rider offers ({assignments.length})
                <span className="ml-auto text-xs font-normal text-ink-3 group-open:hidden">Show</span><span className="ml-auto hidden text-xs font-normal text-ink-3 group-open:inline">Hide</span>
              </summary>
              <ul className="divide-y divide-line border-t border-line">
                {assignments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm sm:px-5">
                    <StatusText value={a.status} />
                    <span className="font-medium text-ink">{a.rider?.id ? <Link href={`/admin/riders/${a.rider.id}`} className="hover:underline">{a.rider.user?.full_name ?? "Rider"}</Link> : "Rider"}</span>
                    <span className="text-xs text-ink-3">Offered {formatDateTime(a.offered_at)}{a.responded_at ? ` · responded ${formatTime(a.responded_at)}` : ""}{a.picked_up_at ? ` · picked up ${formatTime(a.picked_up_at)}` : ""}{a.delivered_at ? ` · delivered ${formatTime(a.delivered_at)}` : ""}</span>
                    <span className="ml-auto text-xs tabular text-ink-3">{a.distance_km ?? "?"} km · earns {formatINR(a.earning)}{Number(a.cod_amount) ? ` · COD ${formatINR(a.cod_amount)}` : ""}</span>
                    {offerSource(a) ? <span className="w-full text-xs text-ink-3">{offerSource(a)}</span> : null}
                    {a.failed_at ? <span className="w-full text-xs font-medium text-danger">Delivery failed {formatDateTime(a.failed_at)}{a.failure_reason ? ` · ${a.failure_reason}` : ""}</span> : null}
                    {a.note ? <span className="w-full text-xs text-ink-4">{a.note}</span> : null}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        ) : null}
      </div>
    </>
  );
}

/**
 * How a rider request came about (0073): `dispatch_source` is written by `auto_dispatch` only; a request an
 * admin made by hand carries the note "Assigned by admin". Nothing is shown for rows from before 0073.
 */
function offerSource(a: { note: string | null } & Record<string, unknown>): string | null {
  const source = typeof a.dispatch_source === "string" ? a.dispatch_source : null;
  const rank = typeof a.dispatch_rank === "number" ? a.dispatch_rank : null;
  if (source === "preferred") return rank ? `Offered automatically: preferred rider no. ${rank}` : "Offered automatically: preferred rider";
  if (source === "auto") return "Offered automatically to free riders nearby";
  if (source === "admin" || /^Assigned by admin/i.test(a.note ?? "")) return "Assigned by an admin";
  return null;
}
