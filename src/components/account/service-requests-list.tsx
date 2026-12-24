import type * as React from "react";
import Link from "next/link";
import { Cake, ClipboardList, Gift, MessageCircle, Package, Phone, Truck, Utensils, Check, type LucideIcon } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { cn, formatDateTime, formatINR } from "@/lib/utils";
import { CUSTOMER_STATUS, CUSTOMER_STEPS, KIND_LABEL, REQUEST_DESTINATION_LABEL, URGENCY_LABEL, waDigits, waHref, type MyServiceRequest, type RequestKind, type RequestStatus } from "@/lib/service-requests";
import type { MyServiceRequestsRead } from "@/lib/data/account";

const KIND_ICON: Record<RequestKind, LucideIcon> = { gift_order: Gift, sweets_order: Gift, food_order: Utensils, cake_order: Cake, delivery_order: Truck, bulk_quote: Package, pickup_drop: Truck };
const TONE: Record<RequestStatus, BadgeTone> = { new: "info", contacted: "warning", confirmed: "brand", completed: "success", cancelled: "neutral" };
/** Where a customer sends a new request from: the public service pages. */
const START: { href: string; label: string }[] = [{ href: "/gifts-delivery-merta-city", label: "Gift" }, { href: "/cake-delivery-merta-city", label: "Cake" }, { href: "/sweets-delivery-merta-city", label: "Sweets" }, { href: "/bulk-gifts-sweets-merta-city", label: "Bulk order" }];

/**
 * Account → Service requests: the customer's own requests (gift, cake, sweets, food, urgent delivery, bulk
 * quotation, pickup and drop) with what became of each. Everything shown is the request's own row: the status
 * staff set in Admin → Requests, the charge they told the customer, and what the customer wrote. No time is
 * promised and a request is never called an order: it is confirmed by a person on a call.
 */
export function ServiceRequestsList({ read, phone, whatsapp, start }: { read: MyServiceRequestsRead; phone: string; whatsapp: string | null; /** The "New request" button (the same sheet as the + in the page bar). */ start?: React.ReactNode }) {
  if (read.state === "not_migrated") return <Notice title="Not switched on yet" body="Your requests will be listed here soon. Until then we will call you about each request you send." />;
  if (read.state === "error") return <Notice title="Couldn't load your requests" body="Please check your connection and open this page again." />;
  const wa = waDigits(whatsapp);
  if (!read.requests.length) {
    return (
      <EmptyState icon={<ClipboardList className="h-7 w-7" />} title="No service requests yet" description="Need a gift, a cake or sweets for an occasion, or a bulk order? Send a request and you can follow it here."
        action={start ?? <StartLinks />} />
    );
  }
  const open = read.requests.filter((r) => r.status === "new" || r.status === "contacted" || r.status === "confirmed");
  const past = read.requests.filter((r) => r.status === "completed" || r.status === "cancelled");
  return (
    <div className="space-y-6">
      {open.length ? <Group title="In progress" list={open} phone={phone} wa={wa} /> : null}
      {past.length ? <Group title="Past requests" list={past} phone={phone} wa={wa} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4">
        <p className="text-sm font-semibold text-ink">Need something else?</p>
        {start ?? <StartLinks />}
      </div>
    </div>
  );
}

function StartLinks() {
  return (
    <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
      {START.map((s) => <Link key={s.href} href={s.href} className="tap inline-flex min-h-10 items-center rounded-full border border-brand-200 bg-brand-50 px-4 text-sm font-semibold text-brand-800 hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">{s.label}</Link>)}
    </div>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-2 bg-card px-4 py-8 text-center">
      <p className="font-display text-base font-bold text-ink">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">{body}</p>
    </div>
  );
}

function Group({ title, list, phone, wa }: { title: string; list: MyServiceRequest[]; phone: string; wa: string | null }) {
  return (
    <section>
      <h2 className="mb-2 px-0.5 text-[13px] font-bold uppercase tracking-wide text-ink-3">{title} · {list.length}</h2>
      <ul className="space-y-3">{list.map((r) => <RequestCard key={r.id} r={r} phone={phone} wa={wa} />)}</ul>
    </section>
  );
}

function RequestCard({ r, phone, wa }: { r: MyServiceRequest; phone: string; wa: string | null }) {
  const Icon = KIND_ICON[r.kind] ?? ClipboardList;
  const status = CUSTOMER_STATUS[r.status] ?? CUSTOMER_STATUS.new;
  const active = r.status === "new" || r.status === "contacted" || r.status === "confirmed";
  const place = [r.destination && r.destination !== "home" ? REQUEST_DESTINATION_LABEL[r.destination] : null, r.place_name, r.place_detail, r.drop_location].filter(Boolean).join(", ");
  const when = r.preferred_at ? formatDateTime(r.preferred_at) : r.urgency === "today" ? "The same day" : URGENCY_LABEL[r.urgency] ?? null;
  const rows: [string, string | null][] = [
    ["Occasion", r.occasion], ["Quantity", r.quantity], ["Pickup from", r.pickup_location], [r.kind === "pickup_drop" ? "Drop at" : "Deliver to", place || null],
    ["When", when], ["Receiver", r.recipient_name], ["Gift message", r.gift_message], ["Your note", r.notes], ["Hand over", r.via_reception ? "At reception" : null],
  ];
  const charge = r.quoted_charge != null && Number(r.quoted_charge) > 0 ? formatINR(r.quoted_charge) : null;
  const step = CUSTOMER_STEPS.findIndex((s) => s.status === r.status);
  return (
    <li className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-ink-3">{KIND_LABEL[r.kind] ?? "Request"} · {r.request_number}</p>
          <p className="mt-0.5 line-clamp-2 font-display text-[15px] font-bold leading-snug text-ink">{r.item_type}</p>
        </div>
        <Badge tone={TONE[r.status] ?? "neutral"} className="shrink-0">{status.label}</Badge>
      </div>

      {r.status !== "cancelled" ? (
        <ol aria-label={`Status: ${status.label}`} className="mt-3.5 grid grid-cols-4">
          {CUSTOMER_STEPS.map((s, i) => {
            const done = i <= step;
            return (
              <li key={s.status} className="relative flex flex-col items-center text-center" aria-current={i === step ? "step" : undefined}>
                {i > 0 ? <span aria-hidden className={cn("absolute right-1/2 top-[9px] h-0.5 w-full", done ? "bg-brand-600" : "bg-line-2")} /> : null}
                <span className={cn("relative z-[1] flex h-5 w-5 items-center justify-center rounded-full border-2", done ? "border-brand-600 bg-brand-600 text-white" : "border-line-2 bg-card")}>{done ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> : null}</span>
                <span className={cn("mt-1 text-[11px] leading-tight", i === step ? "font-bold text-ink" : done ? "font-semibold text-ink-2" : "text-ink-3")}>{s.label}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
      <p className="mt-3 rounded-xl bg-surface px-3 py-2 text-[13px] leading-snug text-ink-2">{status.line}{charge ? <> <span className="font-semibold text-ink">Charge told to you: {charge}.</span></> : null}</p>

      <dl className="mt-3 space-y-1.5 text-[13px]">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex gap-3"><dt className="w-24 shrink-0 text-ink-3">{k}</dt><dd className="min-w-0 flex-1 break-words text-ink">{v}</dd></div>
        ))}
        <div className="flex gap-3"><dt className="w-24 shrink-0 text-ink-3">Sent on</dt><dd className="min-w-0 flex-1 text-ink">{formatDateTime(r.created_at)}</dd></div>
      </dl>

      {active ? (
        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={cn("tap flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line-2 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600", wa ? "" : "col-span-2")}><Phone className="h-4 w-4" aria-hidden />Call us</a>
          {wa ? <a href={waHref(wa, `Hello Merta Deal, about my request ${r.request_number} (${KIND_LABEL[r.kind] ?? "request"}).`)} target="_blank" rel="noopener" className="tap flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-600 text-sm font-bold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"><MessageCircle className="h-4 w-4" aria-hidden />WhatsApp</a> : null}
        </div>
      ) : null}
    </li>
  );
}
