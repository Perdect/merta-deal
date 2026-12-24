"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Cake, ChevronRight, Gift, Package, Plus, Truck, Utensils, Bike, Candy, type LucideIcon } from "lucide-react";
import { BottomSheet } from "@/components/ui/overlay";
import { ServiceRequestForm } from "@/components/services/service-request-form";
import { NEW_REQUEST_OPTIONS, type RequestKind } from "@/lib/service-requests";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

const ICON: Record<RequestKind, LucideIcon> = { gift_order: Gift, cake_order: Cake, sweets_order: Candy, food_order: Utensils, bulk_quote: Package, delivery_order: Truck, pickup_drop: Bike };

/**
 * "+" on Account → Service requests: a sheet that first asks what the request is for, then shows that kind's
 * own form (the same `ServiceRequestForm` the public service pages use, started with the customer's name and
 * mobile). A request is still not a booking: the form says so and the team confirms on a call. When one is
 * saved the list behind re-reads itself. `variant="button"` is the same thing as a labelled button.
 */
export function NewRequestButton({ variant = "icon", whatsapp, tel, phone, initial, sample }: {
  variant?: "icon" | "button"; whatsapp: string | null; tel: string; phone: string; initial?: { name?: string | null; phone?: string | null }; /** Development preview only: nothing is sent. */ sample?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<RequestKind | null>(null);
  const saved = React.useRef(false);
  const picked = NEW_REQUEST_OPTIONS.find((o) => o.kind === kind);
  const start = () => { haptic("tap"); setKind(null); saved.current = false; setOpen(true); };
  const close = () => { setOpen(false); if (saved.current) router.refresh(); };
  return (
    <>
      {variant === "icon" ? (
        <button type="button" onClick={start} aria-label="New service request" title="New service request" className="tap flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 text-white shadow-card transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
          <Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden />
        </button>
      ) : (
        <button type="button" onClick={start} className="tap inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-bold text-white transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
          <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden />New request
        </button>
      )}
      <BottomSheet open={open} onClose={close} title={picked ? `${picked.label} request` : "New service request"} description={picked ? undefined : "What do you need? We call you to confirm before anything is booked."}>
        {picked ? (
          <div className="pt-1">
            <button type="button" onClick={() => setKind(null)} className="tap -ml-1 mb-2 inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-600"><ArrowLeft className="h-4 w-4" aria-hidden />Choose something else</button>
            <ServiceRequestForm key={picked.kind} kind={picked.kind} title={picked.title} hindi={picked.hindi} submit={picked.submit} whatsapp={whatsapp} tel={tel} phone={phone} initial={initial} bare sample={sample} onSaved={() => { saved.current = true; }} />
          </div>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {NEW_REQUEST_OPTIONS.map((o) => {
              const Icon = ICON[o.kind];
              return (
                <li key={o.kind}>
                  <button type="button" onClick={() => { haptic("tick"); setKind(o.kind); }} className={cn("tap flex w-full items-center gap-3 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600")}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-bold text-ink">{o.label}</span>
                      <span className="block text-[13px] leading-snug text-ink-3">{o.blurb}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-4" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </BottomSheet>
    </>
  );
}
