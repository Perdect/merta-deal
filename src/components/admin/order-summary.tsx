import { Suspense } from "react";
import Link from "next/link";
import { lineOptionsText } from "@/lib/cake";
import { Bike, Check, CheckCircle2, ClipboardCheck, Clock, CreditCard, ExternalLink, Home, MapPin, MessageSquareText, Navigation, Package, PackageCheck, Phone, ShieldCheck, User, XCircle, type LucideIcon } from "lucide-react";
import type { OrderTracking } from "@/types/app";
import { ProductImage } from "@/components/shop/product-image";
import { DetailList, OrderStatusPill, PaymentStatusPill, paymentMethodLabel, StatusPill, StatusText } from "@/components/admin/kit";
import { ORDER_STATUS_META } from "@/lib/order-status";
import { STAGE_LABEL } from "@/lib/orders/attention";
import { VEHICLE_LABEL } from "@/components/admin/ops/pills";
import { SupportConfirmDelivery } from "./rider-payouts";
import { RiderGpsAge } from "./order-actions";
import { AttentionNotice } from "./orders-sla/attention-ui";
import { Fold, UpiConfirmInline } from "./orders-sla/panel-parts";
import { OrderEventLog } from "./orders-sla/event-log";
import { DeliveryOtpHistory } from "./delivery-otp-history";
import type { OrderTiming } from "@/lib/data/order-sla";
import { cn, formatINR, formatDateTime, formatTime, minutesUntil } from "@/lib/utils";

export type AddressSnapshot = { full_name: string; phone: string; house: string; street: string; area: string; landmark?: string; city: string; pincode: string; lat?: number; lng?: number };

const TERMINAL = ["delivered", "completed", "cancelled", "rejected"];

/** A gap in minutes as words an operator reads at a glance: "12 min", "2 hr 5 min", "3 d". */
export function minutesLabel(minutes: number) {
  const m = Math.abs(Math.round(minutes));
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.floor(m / 1440)} d`;
}

/** Section heading: an icon plus the words, never an icon alone. */
function Heading({ icon: Icon, children, id }: { icon: LucideIcon; children: React.ReactNode; id?: string }) {
  return <h3 id={id} className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-3"><Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />{children}</h3>;
}

/** Tap-to-call link that says what it does; a full-height touch target on phones. */
function CallLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={href} className={cn("mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-md border border-line-2 bg-card px-2.5 text-sm font-semibold text-brand-700 transition-colors duration-150 hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600 pointer-coarse:min-h-11 motion-reduce:transition-none", className)}>
      <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden />{children}
    </a>
  );
}

/** What the status means for the person running the shop (the shared descriptions are written for customers). */
const ADMIN_STATUS_LINE: Record<string, string> = {
  placed: "New order: accept it to start packing.",
  confirmed: "Accepted: pack the items.",
  preparing: "Being packed.",
  ready_for_pickup: "Packed: waiting for a rider to take it.",
  rider_assigned: "A rider has it and is coming to the shop.",
  out_for_delivery: "The rider has the bag and is on the way to the customer.",
  delivered: "Handed over to the customer.",
  completed: "Delivered and closed.",
  cancelled: "Cancelled.",
  rejected: "Could not be fulfilled.",
};

/** The order's journey as six steps; each step's time is the first time the history recorded it. */
const FLOW: { key: string; label: string; icon: LucideIcon; reached: string[] }[] = [
  { key: "placed", label: "Placed", icon: ClipboardCheck, reached: ["placed"] },
  { key: "confirmed", label: "Accepted", icon: CheckCircle2, reached: ["confirmed"] },
  { key: "preparing", label: "Packing", icon: Package, reached: ["preparing"] },
  { key: "ready", label: "Packed", icon: PackageCheck, reached: ["ready_for_pickup"] },
  { key: "out", label: "On the way", icon: Navigation, reached: ["rider_assigned", "out_for_delivery"] },
  { key: "done", label: "Delivered", icon: Home, reached: ["delivered", "completed"] },
];
const FLOW_INDEX: Record<string, number> = { placed: 0, confirmed: 1, preparing: 2, ready_for_pickup: 3, rider_assigned: 4, out_for_delivery: 4, delivered: 5, completed: 5 };

function OrderFlow({ t }: { t: OrderTracking }) {
  const status = t.order.status;
  const stopped = status === "cancelled" || status === "rejected";
  const at = (statuses: string[]) => {
    const h = t.history.find((x) => statuses.includes(x.status));
    return h ? h.created_at : statuses.includes("placed") ? t.order.created_at : null;
  };
  // A cancelled order shows how far it got: the furthest step its history reached.
  const reachedIndex = stopped ? Math.max(0, ...t.history.map((h) => FLOW_INDEX[h.status] ?? -1)) : FLOW_INDEX[status] ?? 0;
  return (
    <ol className="mt-4 grid grid-cols-6 gap-1" aria-label="Order progress">
      {FLOW.map((step, i) => {
        const when = at(step.reached);
        const done = i < reachedIndex || (i === reachedIndex && (status === "delivered" || status === "completed"));
        const current = !stopped && i === reachedIndex && !done;
        const Icon = step.icon;
        return (
          <li key={step.key} className="relative flex min-w-0 flex-col items-center text-center" aria-current={current ? "step" : undefined}>
            {i > 0 ? <span aria-hidden className={cn("absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2", i <= reachedIndex && !(stopped && i > reachedIndex) ? "bg-brand-600" : "bg-line-2")} /> : null}
            <span className={cn("relative z-[1] flex h-8 w-8 items-center justify-center rounded-full border-2",
              done ? "border-brand-600 bg-brand-600 text-white" : current ? "border-brand-600 bg-card text-brand-700 ring-4 ring-brand-100" : stopped && i === reachedIndex + 1 ? "border-danger bg-danger-50 text-danger" : "border-line-2 bg-card text-ink-4")}>
              {done ? <Check className="h-4 w-4" aria-hidden /> : stopped && i === reachedIndex + 1 ? <XCircle className="h-4 w-4" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />}
            </span>
            <span className={cn("mt-1.5 text-[11px] font-semibold leading-tight", current ? "text-brand-700" : done ? "text-ink" : "text-ink-4")}>{stopped && i === reachedIndex + 1 ? (status === "rejected" ? "Rejected" : "Cancelled") : step.label}</span>
            <span className="text-[10px] tabular text-ink-3">{when && (done || current || i <= reachedIndex) ? formatTime(when) : "\u00a0"}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** One person or place as a compact card: icon tile, the label, the main line, a quieter line and an action. */
function InfoCard({ icon: Icon, label, id, children, action }: { icon: LucideIcon; label: string; id: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col rounded-xl border border-line bg-card p-3">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2" aria-hidden><Icon className="h-4 w-4" /></span>
        <h3 id={id} className="text-xs font-semibold uppercase tracking-wide text-ink-3">{label}</h3>
      </div>
      <div className="mt-2 min-w-0 flex-1">{children}</div>
      {action ? <div className="mt-2">{action}</div> : null}
    </section>
  );
}

/**
 * Order facts shared by the quick-view panel and the full order page. Server component.
 * Essentials first: status, payment and the promise time, with what is wrong and what to do (only when
 * something is; in the panel that notice leads) → customer with a call button → address → rider with
 * the recorded times → items with the total → the record of events (open in the panel, folded on the
 * page) → the bill breakdown and the less-used details, folded. The actions are `OrderAdminActions`,
 * which both hosts place between the "status" and "details" parts.
 */
export function OrderFacts({ t, compact, timing, part = "all" }: {
  t: OrderTracking; compact?: boolean; timing?: OrderTiming;
  /**
   * The hosts draw the facts in parts with the actions between them. The order page: "status" (which
   * carries the notice) → actions → "details". The panel (`compact`): "attention" (what is wrong and
   * what to do, and the UPI check) → actions → "status" (without the notice) → "details".
   */
  part?: "all" | "attention" | "status" | "details";
}) {
  const o = t.order;
  const addr = o.address_snapshot as unknown as AddressSnapshot;
  const phone = addr.phone || t.customer?.phone || "";
  const closed = TERMINAL.includes(o.status);
  const done = o.status === "delivered" || o.status === "completed";
  const eta = minutesUntil(o.promised_at);
  const late = eta != null && eta < 0 && !closed;
  // Delivered: how the real delivery time compares with the promise (both are stored on the order).
  const overrun = done && o.delivered_at && o.promised_at ? Math.round((new Date(o.delivered_at).getTime() - new Date(o.promised_at).getTime()) / 60000) : null;
  const farOff = eta != null && Math.abs(eta) > 12 * 60;
  const a = t.assignment;
  const riderOn = a && a.status !== "offered";
  const events = t.history.length + (timing?.events.length ?? 0);
  const lastEvent = t.history.length ? t.history[t.history.length - 1] : null;
  // A recorded time: the clock alone when it is recent, with its date when it is not (or when "now" is not known here).
  const stamp = (at: string) => (timing && Math.abs(timing.now - new Date(at).getTime()) <= 12 * 3600e3 ? formatTime(at) : formatDateTime(at));
  const riderTimes = a ? [a.accepted_at ? `Accepted ${stamp(a.accepted_at)}` : null, a.picked_up_at ? `picked up ${stamp(a.picked_up_at)}` : null, a.delivered_at ? `delivered ${stamp(a.delivered_at)}` : null].filter(Boolean).join(" · ") : "";
  // What is wrong and what to do, and the UPI check when one is waiting. The panel leads with them; the page shows them under the status.
  const attentionBlock = (
    <>
      {timing ? <AttentionNotice attention={timing.attention} sla={timing.sla} now={timing.now} /> : null}
      {timing?.upi && !closed ? <UpiConfirmInline orderId={o.id} orderNumber={o.order_number} amount={timing.upi.amount} claimedAt={timing.upi.claimed_at} reference={timing.upi.reference} checkedAt={timing.upi.checked_at} /> : null}
    </>
  );

  if (part === "attention") return timing && (timing.attention.reasons.some((r) => r.kind !== "new" && r.kind !== "unpaid") || timing.attention.onHold || (timing.upi && !closed)) ? <div className="space-y-5">{attentionBlock}</div> : null;
  return (
    <div className="space-y-5">
      {part !== "details" ? (
        <>
      {compact && part === "all" ? attentionBlock : null}
      {/* Status, money and the promise in one card, then the order's journey as steps with their real times. */}
      <section aria-label="Status, payment and promise time" className="rounded-2xl border border-line bg-card p-4 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <OrderStatusPill status={o.status} />
            <p className="mt-1.5 text-sm text-ink-2">{ADMIN_STATUS_LINE[o.status] ?? ORDER_STATUS_META[o.status].description}{o.cancel_reason ? ` · ${o.cancel_reason}` : ""}{o.reject_reason ? ` · ${o.reject_reason}` : ""}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1 text-right">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink-3"><Clock className="h-3.5 w-3.5" aria-hidden />{done && o.delivered_at ? "Delivered" : "Promised by"}</span>
            {done && o.delivered_at ? (
              <>
                <span className="text-sm font-semibold tabular text-ink">{formatDateTime(o.delivered_at)}</span>
                {overrun != null ? <StatusPill tone={overrun > 0 ? "amber" : "green"}>{overrun > 0 ? `${minutesLabel(overrun)} after the promise` : "On time"}</StatusPill> : null}
              </>
            ) : o.promised_at ? (
              <>
                <span className="text-lg font-bold leading-none tabular text-ink">{farOff ? formatDateTime(o.promised_at) : formatTime(o.promised_at)}</span>
                {late ? <StatusPill tone="red">{minutesLabel(eta!)} late</StatusPill> : !closed && eta != null ? <StatusPill tone="neutral">{eta === 0 ? "Due now" : `${minutesLabel(eta)} left`}</StatusPill> : null}
              </>
            ) : <span className="text-sm text-ink-3">No promise time</span>}
          </div>
        </div>
        <OrderFlow t={t} />
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-dashed border-line pt-3 text-sm">
          <span className="flex items-center gap-1.5 text-ink-3"><CreditCard className="h-4 w-4" aria-hidden />{paymentMethodLabel(o.payment_method, true)}</span>
          <PaymentStatusPill status={o.payment_status} />
          <span className="ml-auto font-bold tabular text-ink">{formatINR(o.total, { precise: true })}</span>
        </div>
      </section>

      {!compact ? attentionBlock : null}

      {o.status === "out_for_delivery" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-saffron-200 bg-saffron-50 p-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-card text-saffron-700" aria-hidden><ShieldCheck className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1 basis-48">
            <p className="text-sm font-semibold text-ink">{t.otp_locked ? "Delivery code locked after too many wrong tries" : "Waiting for the customer's delivery code"}</p>
            <p className="text-xs text-ink-3">The customer sees it on their order screen{" "}(and by SMS once set up). Can&rsquo;t get it? Confirm with them by phone, then complete here with a reason.</p>
          </div>
          <SupportConfirmDelivery orderId={o.id} cod={o.payment_method === "cod"} total={Number(o.total)} />
        </div>
      ) : null}

      {/* The delivery OTP record (0063), folded shut: shown once the order has been out for delivery. */}
      {o.status === "out_for_delivery" || done || t.history.some((h) => h.status === "out_for_delivery") ? (
        <Suspense fallback={null}><DeliveryOtpHistory orderId={o.id} active={o.status === "out_for_delivery"} /></Suspense>
      ) : null}

        </>
      ) : null}
      {part !== "status" ? (
        <>
      {/* Who and where, as three cards with their one action each. */}
      <div className="grid gap-3 sm:grid-cols-3">
        <InfoCard icon={User} label="Customer" id="qv-customer"
          action={phone ? <CallLink href={`tel:+91${phone}`} className="mt-0 w-full justify-center">Call</CallLink> : null}>
          <Link href={`/admin/users/${o.user_id}`} className="block break-words text-sm font-semibold text-ink hover:underline">{addr.full_name || t.customer?.name || "Customer"}</Link>
          <p className="text-xs tabular text-ink-3">{phone ? `+91 ${phone}` : "No phone number on this order"}</p>
        </InfoCard>

        <InfoCard icon={MapPin} label="Deliver to" id="qv-address"
          action={typeof addr.lat === "number" && typeof addr.lng === "number"
            ? <a href={`https://www.google.com/maps/search/?api=1&query=${addr.lat},${addr.lng}`} target="_blank" rel="noreferrer" className="inline-flex min-h-8 w-full items-center justify-center gap-1.5 rounded-md border border-line-2 bg-card px-2.5 text-sm font-semibold text-brand-700 hover:border-brand-300 hover:bg-brand-50 pointer-coarse:min-h-11"><ExternalLink className="h-3.5 w-3.5" aria-hidden />Open in Maps</a>
            : <p className="text-xs font-semibold text-warning">No map pin on this address</p>}>
          <p className="break-words text-sm text-ink-2">{[addr.house, addr.street, addr.area, addr.landmark, `${addr.city} – ${addr.pincode}`].filter(Boolean).join(", ")}</p>
          <p className="mt-1 text-xs capitalize text-ink-3">{o.delivery_type} delivery{o.scheduled_slot_start ? ` · ${formatDateTime(o.scheduled_slot_start)}–${formatTime(o.scheduled_slot_end)}` : ""}</p>
        </InfoCard>

        <InfoCard icon={Bike} label="Rider" id="qv-rider"
          action={riderOn && a.rider.phone ? <CallLink href={`tel:${a.rider.phone}`} className="mt-0 w-full justify-center">Call rider</CallLink> : null}>
          {riderOn ? (
            <>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-ink">{a.rider.name ?? "Rider"}<StatusText value={a.status} /></p>
              <p className="mt-0.5 text-xs text-ink-3">
                {[VEHICLE_LABEL[a.rider.vehicle_type as keyof typeof VEHICLE_LABEL] ?? a.rider.vehicle_type, a.rider.vehicle_number].filter(Boolean).join(" · ")}
                <RiderGpsAge assignmentId={a.id} initial={a.last_location} active={["accepted", "picked_up"].includes(a.status)} />
              </p>
              {riderTimes ? <p className="mt-0.5 text-xs tabular text-ink-3">{riderTimes}</p> : null}
            </>
          ) : a ? (
            <>
              <StatusPill tone="amber">Offer sent</StatusPill>
              <p className="mt-1 text-xs text-ink-3">Waiting for a rider to accept · open until {formatTime(a.expires_at)}.</p>
            </>
          ) : <StatusPill tone="neutral">Not assigned yet</StatusPill>}
        </InfoCard>
      </div>

      {o.delivery_instructions || o.customer_note ? (
        <div className="rounded-xl border border-line bg-surface px-3 py-2.5">
          {o.delivery_instructions ? <p className="flex items-start gap-1.5 text-sm text-ink"><MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden /><span><span className="font-semibold text-ink-3">Instructions: </span>{o.delivery_instructions}</span></p> : null}
          {o.customer_note ? <p className="mt-1 break-words text-sm text-ink-2"><span className="font-semibold text-ink-3">Note from the customer: </span>{o.customer_note}</p> : null}
        </div>
      ) : null}

      <section aria-labelledby="qv-items">
        <Heading icon={Package} id="qv-items">Items ({o.item_count})</Heading>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {t.items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 px-3 py-2">
              <ProductImage image={i.image_url} productName={i.product_name} className="h-10 w-10 shrink-0 rounded-lg" sizes="40px" />
              <span className="min-w-0 flex-1">
                <Link href={`/admin/products/${i.product_id}`} className="line-clamp-2 text-sm font-medium text-ink hover:underline">{i.product_name}</Link>
                <span className="block text-xs text-ink-3">{i.pack_label ? `${i.pack_label} · ` : ""}<span className="font-semibold text-ink-2">Qty {i.quantity}</span> × {formatINR(i.unit_price)}</span>
                {lineOptionsText(i) ? <span className="block text-xs font-semibold text-saffron-700">{lineOptionsText(i)}</span> : null}
              </span>
              <span className="shrink-0 text-sm font-semibold tabular text-ink">{formatINR(i.line_total)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 flex items-baseline justify-between gap-3 px-1 text-sm"><span className="text-ink-3">Total{o.payment_method === "cod" && !closed ? " to collect" : ""}</span><span className="font-semibold tabular text-ink">{formatINR(o.total, { precise: true })}</span></p>
      </section>

      <Fold id="qv-timeline" title="Timeline" icon="timeline" defaultOpen={Boolean(compact)} summary={lastEvent ? `${events} recorded ${events === 1 ? "event" : "events"} · last: ${ORDER_STATUS_META[lastEvent.status].label}, ${formatDateTime(lastEvent.created_at)}` : "No events recorded"}>
        <OrderEventLog history={t.history} events={timing?.events ?? []} />
      </Fold>

      <Fold id="qv-bill" title="Bill breakdown" icon="bill" defaultOpen={false} summary={`Total ${formatINR(o.total, { precise: true })}${Number(o.coupon_discount) > 0 ? ` · coupon ${o.coupon_code ?? ""}` : ""}${Number(o.delivery_fee) ? "" : " · free delivery"}`}>
        <DetailList items={[
          // Rows that add up to the total: items at the selling price (MRP savings shown as information only).
          { label: "Items", value: formatINR(o.subtotal) },
          ...(Number(o.item_discount) > 0 ? [{ label: "Saved on MRP (already in Items)", value: formatINR(o.item_discount) }] : []),
          ...(Number(o.coupon_discount) > 0 ? [{ label: `Coupon ${o.coupon_code ?? ""}`, value: `− ${formatINR(o.coupon_discount)}` }] : []),
          { label: "Delivery", value: Number(o.delivery_fee) ? formatINR(o.delivery_fee) : "Free" },
          ...(Number(o.platform_fee) > 0 ? [{ label: "Platform fee", value: formatINR(o.platform_fee) }] : []),
          ...(Number(o.tax_amount) > 0 ? [{ label: "GST on fees", value: formatINR(o.tax_amount, { precise: true }) }] : []),
          { label: "Total", value: formatINR(o.total, { precise: true }), strong: true },
        ]} />
        {t.payment ? <p className="mt-2 text-xs text-ink-3">Paid through {t.payment.provider}{t.payment.provider_order_id ? ` · ${t.payment.provider_order_id}` : ""}{t.payment.refund_required ? " · refund required" : ""}</p> : null}
      </Fold>

      <Fold id="qv-more" title="More details" icon="more" defaultOpen={false} summary={`Placed ${formatDateTime(o.created_at)} · pickup from ${t.pickup.name}`}>
        <DetailList items={[
          { label: "Placed", value: formatDateTime(o.created_at) },
          { label: "Delivery type", value: <span className="capitalize">{o.delivery_type}{o.scheduled_slot_start ? ` · ${formatDateTime(o.scheduled_slot_start)}–${formatTime(o.scheduled_slot_end)}` : ""}</span> },
          { label: "Pickup point", value: <span className="break-words">{[t.pickup.name, t.pickup.address_line1, t.pickup.area].filter(Boolean).join(", ")}</span> },
          ...(timing?.sla ? [{ label: "Stage now", value: `${STAGE_LABEL[timing.sla.stage]}${timing.sla.target_minutes > 0 ? ` · target ${timing.sla.target_minutes} min` : " · not timed"}${timing.sla.on_hold ? " · on hold until its slot" : ""}` }] : []),
          ...(!compact ? [{ label: "Rider earning", value: formatINR(o.rider_earning) }] : []),
        ]} />
      </Fold>
        </>
      ) : null}
    </div>
  );
}
