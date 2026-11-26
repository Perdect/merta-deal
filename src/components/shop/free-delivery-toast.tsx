"use client";
import * as React from "react";
import { Bike } from "lucide-react";
import { useCartStore } from "@/stores/cart-store";
import { formatINR } from "@/lib/utils";
import type { CartSummary } from "@/types/app";

/** The fee this cart no longer pays because it crossed the free-delivery amount, or 0. Read from the server's own summary. */
function savedByThreshold(s: CartSummary | null): number {
  if (!s || s.empty || s.item_count === 0 || s.referral_delivery_credit) return 0;
  if (!(s.free_delivery_threshold > 0) || s.free_delivery_gap > 0) return 0;
  return Math.max(0, Number(s.delivery_fee_waived ?? 0));
}

const SHOW_MS = 4500;

/**
 * "Free delivery unlocked for you!" — a dark pill that appears for a few seconds at the moment the cart
 * crosses the free-delivery amount (an add that takes it over, never on page load or for a cart that was
 * already over), with the fee it saves as the server worked it out. Nothing shows when no fee is waived.
 * Phones: above the cart bar; larger screens: bottom right. Announced politely to screen readers.
 */
export function FreeDeliveryToast() {
  const [shown, setShown] = React.useState<{ saved: number; at: number } | null>(null);

  // Listens to the cart store itself, so two summaries in quick succession (the server's answer straight
  // after an add) can never cancel the moment: what counts is the step from no waiver to a waiver.
  React.useEffect(() => useCartStore.subscribe((state, prev) => {
    if (state.summary === prev.summary || !state.summary) return;
    const saved = savedByThreshold(state.summary);
    // The first summary after a page load is only the baseline: a cart that was already over says nothing.
    if (!prev.summary) return;
    if (saved === 0) { setShown(null); return; }
    if (savedByThreshold(prev.summary) === 0) setShown({ saved, at: Date.now() });
  }), []);

  React.useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [shown]);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 z-[65] flex justify-center px-4 bottom-[calc(var(--bottom-nav-h)+var(--safe-bottom)+var(--cart-bar-h)+16px)] md:left-auto md:bottom-6 md:right-6 md:justify-end md:px-0">
      {shown ? (
        <div key={shown.at} className="flex w-full max-w-sm items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-white shadow-float motion-safe:animate-slide-up md:w-auto md:min-w-[300px]">
          <span aria-hidden className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 ring-2 ring-brand-500">
            <Bike className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-bold leading-snug">Free delivery unlocked for you!</span>
            <span className="block text-[13px] text-white/75">Saved {formatINR(shown.saved)}</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
