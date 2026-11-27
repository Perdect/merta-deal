"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bike, Check, ChevronRight, PackageCheck, Phone, Scale, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { fulfilOrderAction } from "@/lib/actions/admin";
import type { NextStep } from "@/lib/orders/attention";
import { cn } from "@/lib/utils";

const linkBtn = "tap inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm px-3.5 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 pointer-coarse:h-11";
const primary = "bg-brand-600 text-white hover:bg-brand-700";
const quiet = "border border-line-2 bg-card text-ink-2 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800";

/**
 * The one next step for an order, as a button on its list row. Two steps run from the row itself
 * (Accept, Packed · call rider) through the same server action the order panel uses; the others need a
 * choice or a reference and open the panel at the right place. With nothing to do it is a plain View.
 * The database has the last word: a refusal comes back as a message and the row refreshes.
 */
export function OrderRowAction({ orderId, orderNumber, step, viewHref }: { orderId: string; orderNumber: string; step: NextStep | null; viewHref: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);

  if (!step) return <Link href={viewHref} scroll={false} aria-label={`View order ${orderNumber}`} className={cn(linkBtn, quiet)}>View</Link>;

  if (step.key === "call_rider") {
    return <a href={`tel:${step.phone}`} aria-label={`Call the rider for order ${orderNumber}`} className={cn(linkBtn, primary)}><Phone className="h-4 w-4" aria-hidden />{step.label}</a>;
  }

  if (!step.direct) {
    const href = step.key === "assign" ? `${viewHref}&do=assign` : viewHref;
    const Icon = step.key === "confirm_upi" ? Smartphone : step.key === "assign" ? Bike : step.key === "review" ? Scale : ChevronRight;
    return <Link href={href} scroll={false} aria-label={`${step.label}: order ${orderNumber}`} className={cn(linkBtn, step.key === "open" ? quiet : primary)}><Icon className="h-4 w-4" aria-hidden />{step.label}</Link>;
  }

  const run = async () => {
    if (busy) return;
    setBusy(true);
    const r = await fulfilOrderAction(orderId, step.key === "accept" ? "accept" : "ready");
    setBusy(false);
    if (!r.ok) { toast.error(`Order ${orderNumber}`, r.error); router.refresh(); return; }
    if (step.key === "accept") toast.success(`Order ${orderNumber} accepted`);
    else toast.success(r.data.assignment_id ? `Order ${orderNumber} packed · rider requested` : `Order ${orderNumber} packed`, r.data.assignment_id ? undefined : "No free rider right now. It goes out as soon as one is free; the alert says why.");
    router.refresh();
  };
  return (
    <Button size="sm" className="pointer-coarse:h-11" loading={busy} onClick={run} aria-label={`${step.label}: order ${orderNumber}`}>
      {step.key === "accept" ? <Check className="h-4 w-4" aria-hidden /> : <PackageCheck className="h-4 w-4" aria-hidden />}{step.label}
    </Button>
  );
}
