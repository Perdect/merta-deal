"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Bike, RefreshCw, XCircle, RotateCcw, Wifi, WifiOff, MapPinOff, UserMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Modal, ConfirmDialog } from "@/components/ui/overlay";
import { Alert } from "@/components/ui/states";
import { Avatar, StarRating } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { GPS_STALE_MS, gpsAgeWords, publishRiderFix, useNow, useOrderRealtime, useRiderFix } from "@/hooks/use-order-realtime";
import { assignRiderAction, unassignRiderAction, redispatchAction, adminCancelOrderAction, issueRefundAction, markRefundManualAction } from "@/lib/actions/admin";
import type { OrderTracking, TrackingLocation } from "@/types/app";
import type { LiveRider } from "@/lib/data/admin";
import type { LiveRiderRow } from "./ops/pills";
import { FulfilActions } from "./fulfil-actions";
import { MarkDeliveredButton } from "./mark-delivered";
import { KeepOpenButton } from "./orders-sla/panel-parts";
import { refundWords, stockAndRiderWords } from "./orders-sla/words";
import { cn, formatINR, haversineKm, timeAgo } from "@/lib/utils";

/**
 * " · GPS 20 s ago" on the order's rider card. The age counts up by itself and follows the fixes the order's
 * subscription receives (the server-rendered text only changed when the page was refreshed, so "GPS 1 min ago"
 * could sit there for an hour). Past a minute, while the rider is on the job, it reads "last GPS …".
 */
export function RiderGpsAge({ assignmentId, initial, active }: { assignmentId: string; /** The last fix the server read. */ initial: TrackingLocation | null; /** The rider holds the delivery now (accepted or picked up). */ active: boolean }) {
  const { fix } = useRiderFix(assignmentId, initial);
  const now = useNow(1000);
  if (!fix) return active ? " · no GPS yet" : null;
  if (!now) return " · GPS …";
  const age = Math.max(0, now - new Date(fix.recorded_at).getTime());
  return <span className={cn("tabular", active && age > GPS_STALE_MS && "font-medium text-warning")}> · {active && age > GPS_STALE_MS ? "last GPS" : "GPS"} {gpsAgeWords(age)}</span>;
}

// A rider is only sent for a packed bag (0050): assigning earlier left orders stuck with nothing to collect.
const ASSIGNABLE = ["ready_for_pickup"];
const CANCELLABLE = ["placed", "confirmed", "preparing", "ready_for_pickup", "rider_assigned", "out_for_delivery"];
/** Admin controls for one order: packing, dispatch, cancellation and refunds. Subscribes to realtime so the page refreshes when a rider acts. */
export function OrderAdminActions({ tracking: t, riders, razorpayConfigured, compact, flagged, openAssign }: { tracking: OrderTracking; riders: LiveRider[]; razorpayConfigured: boolean; /** Single row of buttons (quick-view footer). */ compact?: boolean; /** The order carries a "needs a decision" flag (0062). */ flagged?: boolean; /** Open the rider picker straight away (the list's "Assign rider" button). */ openAssign?: boolean }) {
  const router = useRouter();
  const o = t.order;
  const [busy, setBusy] = React.useState<string | null>(null);
  const [assignOpen, setAssignOpen] = React.useState(Boolean(openAssign) && ASSIGNABLE.includes(t.order.status) && (!t.assignment || t.assignment.status === "offered"));
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [unassignOpen, setUnassignOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [refundOpen, setRefundOpen] = React.useState(false);
  const [manualOpen, setManualOpen] = React.useState(false);
  const [refundAmount, setRefundAmount] = React.useState(String(t.payment?.amount ?? o.total));
  const [reference, setReference] = React.useState("");
  const [riderQ, setRiderQ] = React.useState("");
  // The order's one subscription also hears the rider's GPS points: they are passed on, so the map and the rider card's "GPS … ago" follow them.
  const assignmentId = t.assignment?.id ?? null;
  const connected = useOrderRealtime(o.id, assignmentId, () => router.refresh(), (loc) => { if (assignmentId) publishRiderFix(assignmentId, loc); });

  // One action at a time: a second tap (or a different button) while a call is in flight is ignored.
  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) => {
    if (busy) return false;
    setBusy(key); const r = await fn(); setBusy(null);
    if (r.ok) { toast.success(okMsg); router.refresh(); return true; }
    toast.error(r.error ?? "Something went wrong"); return false;
  };

  const pickup = t.pickup.lat != null && t.pickup.lng != null ? { lat: t.pickup.lat, lng: t.pickup.lng } : null;
  // Offered for assigning: a rider who can take an order. Since 0078 the list also carries riders who are offline with a
  // delivery in hand or finishing before going offline; they cannot be sent a new order (the rider on this order stays listed).
  const online = (riders as LiveRiderRow[]).filter((r) => r.current_order?.id === o.id || (r.is_online !== false && !r.finishing && (!r.busy || r.can_take))).map((r) => ({ ...r, km: r.lat != null && r.lng != null && pickup ? haversineKm(r.lat, r.lng, pickup.lat, pickup.lng) : null })).sort((a, b) => (a.km ?? 999) - (b.km ?? 999));
  const visibleRiders = online.filter((r) => !riderQ || (r.name ?? "").toLowerCase().includes(riderQ.toLowerCase()) || (r.vehicle_number ?? "").toLowerCase().includes(riderQ.toLowerCase()));
  const canAssign = ASSIGNABLE.includes(o.status) && (!t.assignment || t.assignment.status === "offered");
  const canCancel = CANCELLABLE.includes(o.status);
  // 0080: a packed order no rider holds can be closed by staff (the owner carried it, the customer collected it). A rider
  // who accepted is unassigned first; a collected order is completed with the OTP or "Complete without OTP".
  const canMarkDelivered = o.status === "ready_for_pickup" && (!t.assignment || !["accepted", "picked_up"].includes(t.assignment.status));
  const refundable = t.payment && t.payment.provider === "razorpay" && ["paid", "authorized", "partially_refunded"].includes(t.payment.status);
  const refundPending = t.payment?.refund_required;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs"><span className="font-semibold text-ink-3">{compact ? "Actions for this order" : ""}</span><span className={cn("inline-flex items-center gap-1 font-semibold", connected ? "text-success" : "text-ink-4")}>{connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}{connected ? "Live updates" : "Refreshing every 20 s"}</span></div>

      {/* What is wrong with the order is said once, at the top of the order facts; only the refund notice sits here, above the button that settles it. */}
      {refundPending ? <Alert tone="danger" title="Refund pending">{formatINR(Number(t.payment!.amount))} was paid online and the order is cancelled. Issue the refund below.</Alert> : null}

      <FulfilActions tracking={t} compact={compact} />
      <div className={cn(compact ? "flex flex-wrap gap-2 [&>button]:h-9 [&>button]:px-3 [&>button]:text-sm" : "grid gap-2")}>
        {canAssign ? <Button variant="primary" disabled={busy !== null} onClick={() => setAssignOpen(true)}><Bike className="h-4 w-4" /> Assign rider</Button> : null}
        {o.status === "ready_for_pickup" ? <Button variant="outline" loading={busy === "dispatch"} disabled={busy !== null} onClick={() => run("dispatch", async () => { const r = await redispatchAction(o.id); if (r.ok && !r.data.assignmentId) return { ok: false, error: "Still no eligible rider within the dispatch radius (online, active, free, not previously declined)." }; return r; }, "Dispatch offer sent to nearest rider")}><RefreshCw className="h-4 w-4" /> Re-run auto-dispatch</Button> : null}
        {canMarkDelivered ? <MarkDeliveredButton orderId={o.id} orderNumber={o.order_number} cod={o.payment_method === "cod"} total={Number(o.total)} disabled={busy !== null} /> : null}
        {t.assignment?.status === "accepted" && o.status === "rider_assigned" ? <Button variant="outline" disabled={busy !== null} onClick={() => setUnassignOpen(true)}><UserMinus className="h-4 w-4" /> Unassign rider</Button> : null}
        {flagged && canCancel ? <KeepOpenButton orderId={o.id} orderNumber={o.order_number} compact={compact} /> : null}
        {canCancel ? <Button variant="outline" className="text-danger" disabled={busy !== null} onClick={() => setCancelOpen(true)}><XCircle className="h-4 w-4" /> Cancel order</Button> : null}
        {refundable ? <Button variant={refundPending ? "danger" : "outline"} disabled={busy !== null} onClick={() => setRefundOpen(true)}><RotateCcw className="h-4 w-4" /> Issue refund</Button> : null}
        {refundPending ? <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setManualOpen(true)}>Mark refunded manually</Button> : null}
        {!canAssign && !canCancel && !refundable && !refundPending ? <p className="text-xs text-ink-3">No actions are available once an order is {o.status.replace(/_/g, " ")}.</p> : null}
      </div>

      <Modal open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign a rider" description={`Online riders sorted by distance to the pickup point (${t.pickup.name}). The rider gets an offer and must accept.`} size="lg">
        <Input placeholder="Filter by name or vehicle" value={riderQ} onChange={(e) => setRiderQ(e.target.value)} aria-label="Filter riders" />
        {visibleRiders.length === 0 ? <p className="py-8 text-center text-sm text-ink-3">{riders.length ? "No free online riders match." : "No riders are online right now."}</p> : (
          <ul className="mt-3 divide-y divide-line">
            {visibleRiders.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2.5">
                <Avatar name={r.name} src={r.avatar_url} size={38} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">{r.name ?? "Rider"} <span className="ml-1 text-xs font-normal capitalize text-ink-3">{r.vehicle_type}{r.vehicle_number ? ` · ${r.vehicle_number}` : ""}</span></p>
                  <p className="flex items-center gap-2 text-xs text-ink-3"><StarRating value={r.rating_avg} size={11} />{r.km != null ? <span className="tabular">{r.km.toFixed(1)} km from pickup</span> : <span className="inline-flex items-center gap-1"><MapPinOff className="h-3 w-3" /> no GPS fix</span>}{r.last_location_at ? <span>· GPS {timeAgo(r.last_location_at)}</span> : null}{r.current_order?.id === o.id ? <Badge tone="info" size="xs">on this order</Badge> : r.busy ? <Badge tone="warning" size="xs">{r.active_count ?? 1} order{(r.active_count ?? 1) === 1 ? "" : "s"} on hand</Badge> : null}</p>
                </div>
                <Button size="sm" className="pointer-coarse:h-11" loading={busy === r.id} disabled={busy !== null} onClick={() => run(r.id, () => assignRiderAction(o.id, r.id), `Offer sent to ${r.name ?? "rider"}`).then((ok) => ok && setAssignOpen(false))}>Assign</Button>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      <Modal open={cancelOpen} onClose={() => (busy ? undefined : setCancelOpen(false))} title="Cancel this order" size="sm" footer={<div className="flex gap-2"><Button variant="outline" fullWidth disabled={busy !== null} onClick={() => setCancelOpen(false)}>Keep order</Button><Button variant="danger" fullWidth loading={busy === "cancel"} onClick={() => run("cancel", () => adminCancelOrderAction(o.id, reason), "Order cancelled").then((ok) => ok && setCancelOpen(false))}>Cancel order</Button></div>}>
        <ul className="mb-3 list-disc space-y-1.5 pl-5 text-sm text-ink-2">
          <li>The customer is told the order is cancelled, with your reason.</li>
          <li>{stockAndRiderWords(t.assignment)}</li>
          <li>{refundWords(o)}</li>
        </ul>
        <Textarea label="Reason (visible to the customer)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Items unavailable today" />
      </Modal>

      <ConfirmDialog open={unassignOpen} onClose={() => (busy ? undefined : setUnassignOpen(false))} title="Unassign this rider?" confirmLabel="Unassign and re-offer" tone="danger" loading={busy === "unassign"}
        description={`${t.assignment?.rider?.name ?? "The rider"} accepted but has not collected the bag. The order goes back to “packed” and is offered to the other online riders at once. The rider is told.`}
        onConfirm={() => run("unassign", () => unassignRiderAction(o.id), "Rider unassigned · the order is offered again").then((ok) => ok && setUnassignOpen(false))} />

      <Modal open={refundOpen} onClose={() => (busy ? undefined : setRefundOpen(false))} title="Issue Razorpay refund" size="sm" footer={<div className="flex gap-2"><Button variant="outline" fullWidth disabled={busy !== null} onClick={() => setRefundOpen(false)}>Cancel</Button><Button fullWidth disabled={!razorpayConfigured} loading={busy === "refund"} onClick={() => run("refund", () => issueRefundAction(o.id, Number(refundAmount)), "Refund sent to Razorpay").then((ok) => ok && setRefundOpen(false))}>Refund {formatINR(Number(refundAmount) || 0)}</Button></div>}>
        {!razorpayConfigured ? <Alert tone="warning" title="Razorpay is not configured" className="mb-3">Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and SUPABASE_SERVICE_ROLE_KEY to refund from here. Until then, refund from the Razorpay dashboard and use “Mark refunded manually”.</Alert> : null}
        <Input label="Amount (₹)" type="number" min={1} step="0.01" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} hint={`Paid ${formatINR(Number(t.payment?.amount ?? 0), { precise: true })}. Partial refunds allowed.`} />
      </Modal>

      <Modal open={manualOpen} onClose={() => (busy ? undefined : setManualOpen(false))} title="Mark refunded manually" description="Use when the money was returned outside Razorpay (bank transfer, UPI, cash)." size="sm" footer={<div className="flex gap-2"><Button variant="outline" fullWidth disabled={busy !== null} onClick={() => setManualOpen(false)}>Cancel</Button><Button fullWidth loading={busy === "manual"} onClick={() => run("manual", () => markRefundManualAction(o.id, reference, Number(refundAmount)), "Marked as refunded").then((ok) => ok && setManualOpen(false))}>Mark refunded</Button></div>}>
        <div className="space-y-3">
          <Input label="Amount (₹)" type="number" min={1} step="0.01" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
          <Input label="Reference / UTR" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR or transaction id" required />
        </div>
      </Modal>
    </div>
  );
}
