"use client";
import * as React from "react";
import { Check, Star } from "lucide-react";
import type { OrderTracking } from "@/types/app";
import { submitReviewAction } from "@/lib/actions/account";
import { BottomSheet } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { toast } from "@/components/ui/toast";
import { ProductImage } from "@/components/shop/product-image";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

const WORDS = ["Tap a star to rate", "Terrible", "Bad", "Okay", "Good", "Loved it!"] as const;
/** Quick reasons for the delivery, by how it went. A tapped chip goes into the review's comment, word for word. */
const GOOD = ["On time", "Polite", "Handled with care", "Followed instructions"];
const BAD = ["Late", "Rude", "Damaged items", "Didn't follow instructions"];

/**
 * Stars as a radio group: big targets, the chosen word under them, arrow keys move, and a ring only for
 * keyboard focus (a tap used to leave a square box on the last star).
 */
function RatingStars({ value, onChange, size, label, showWord = true }: { value: number; onChange: (v: number) => void; size: number; label: string; showWord?: boolean }) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const pick = (n: number) => { haptic("tick"); onChange(n); };
  const onKey = (e: React.KeyboardEvent, n: number) => {
    const next = e.key === "ArrowRight" || e.key === "ArrowUp" ? Math.min(5, n + 1) : e.key === "ArrowLeft" || e.key === "ArrowDown" ? Math.max(1, n - 1) : null;
    if (next == null) return;
    e.preventDefault(); pick(next); refs.current[next - 1]?.focus();
  };
  return (
    <div>
      <div role="radiogroup" aria-label={label} className="flex items-center gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} ref={(el) => { refs.current[n - 1] = el; }} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5, ${WORDS[n]}`}
            tabIndex={value ? (value === n ? 0 : -1) : n === 1 ? 0 : -1} onClick={() => pick(n)} onKeyDown={(e) => onKey(e, n)}
            className="tap -m-1 rounded-full p-1 outline-none transition-transform duration-150 active:scale-90 focus-visible:ring-2 focus-visible:ring-brand-600 motion-reduce:transition-none">
            <Star aria-hidden style={{ width: size, height: size }} strokeWidth={1.6}
              className={cn("transition-colors duration-150", n <= value ? "fill-saffron-500 text-saffron-500" : "fill-surface-2 text-line-2", n === value && "motion-safe:animate-pop")} />
          </button>
        ))}
      </div>
      {showWord ? <p aria-live="polite" className={cn("mt-1.5 text-sm font-semibold", value ? (value >= 4 ? "text-brand-700" : value === 3 ? "text-ink-2" : "text-danger") : "text-ink-3")}>{WORDS[value]}</p> : null}
    </div>
  );
}

export function ReviewSheet({ open, onClose, tracking, onDone }: { open: boolean; onClose: () => void; tracking: OrderTracking; onDone: () => void }) {
  const existing = (t: string, pid?: string) => tracking.reviews.find((r) => r.target === t && (t !== "product" || r.product_id === pid));
  // One row per product, even if it was ordered in two lines.
  const items = React.useMemo(() => [...new Map(tracking.items.map((i) => [i.product_id, i])).values()], [tracking.items]);
  const was = React.useMemo(() => ({
    delivery: existing("delivery")?.rating ?? 0,
    products: Object.fromEntries(items.map((i) => [i.product_id, existing("product", i.product_id)?.rating ?? 0])) as Record<string, number>,
  }), [items, tracking.reviews]); // eslint-disable-line react-hooks/exhaustive-deps
  const [delivery, setDelivery] = React.useState(was.delivery);
  const [products, setProducts] = React.useState<Record<string, number>>(was.products);
  const [tags, setTags] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const hasRider = tracking.assignment?.status === "delivered";
  const rider = tracking.assignment?.rider;

  // Only what is new or changed is sent; a rating already given stays as it is.
  const deliveryNew = hasRider && delivery > 0 && (delivery !== was.delivery || tags.length > 0);
  const productNew = Object.entries(products).filter(([pid, r]) => r > 0 && r !== was.products[pid]);
  const count = (deliveryNew ? 1 : 0) + productNew.length;
  const chips = delivery >= 4 ? GOOD : delivery > 0 ? BAD : [];

  const submit = async () => {
    if (busy || !count) return;
    const tasks: Promise<{ ok: boolean; error?: string }>[] = [];
    if (deliveryNew) tasks.push(submitReviewAction({ orderId: tracking.order.id, target: "delivery", rating: delivery, comment: tags.filter((t) => chips.includes(t)).join(" · ") || undefined }));
    for (const [pid, r] of productNew) tasks.push(submitReviewAction({ orderId: tracking.order.id, target: "product", rating: r, productId: pid }));
    setBusy(true);
    try {
      const failed = (await Promise.all(tasks)).find((r) => !r.ok);
      // Picked stars stay as they are on failure so the customer can simply tap Submit again.
      if (failed) { haptic("warn"); toast.error(failed.error ?? "Could not submit review"); }
      else { haptic("success"); toast.success("Thanks for your feedback!", "It appears after a quick check."); onDone(); onClose(); }
    } catch {
      toast.error("Could not submit your review", "Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="How was your order?" description={`Order ${tracking.order.order_number}`}
      footer={<Button fullWidth size="lg" className="rounded-xl" loading={busy} disabled={busy || !count} onClick={submit}>{count ? `Submit ${count === 1 ? "rating" : `${count} ratings`}` : "Tap the stars to rate"}</Button>}>
      <div className="space-y-4 pt-1">
        {hasRider ? (
          <section aria-label="Rate the delivery" className="rounded-2xl bg-brand-50/60 p-4">
            <div className="flex items-center gap-3">
              <Avatar name={rider?.name ?? "Rider"} src={rider?.avatar_url} size={44} className="shrink-0 ring-2 ring-white" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink-3">Your delivery partner</p>
                <p className="truncate font-display text-base font-bold text-ink">{rider?.name ?? "Rider"}</p>
              </div>
              {was.delivery ? <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold text-brand-700"><Check className="h-3 w-3" aria-hidden />Rated</span> : null}
            </div>
            <div className="mt-3"><RatingStars value={delivery} onChange={(v) => { setDelivery(v); setTags([]); }} size={38} label={`Rate the delivery by ${rider?.name ?? "the rider"}`} /></div>
            {chips.length ? (
              <div className="mt-3">
                <p className="mb-2 text-xs font-semibold text-ink-2">{delivery >= 4 ? "What went well?" : "What went wrong?"} <span className="font-normal text-ink-3">(optional)</span></p>
                <div className="flex flex-wrap gap-2">
                  {chips.map((c) => {
                    const on = tags.includes(c);
                    return (
                      <button key={c} type="button" aria-pressed={on} onClick={() => { haptic("tick"); setTags((t) => (on ? t.filter((x) => x !== c) : [...t, c])); }}
                        className={cn("tap min-h-9 rounded-full border px-3 text-[13px] font-medium transition-colors pointer-coarse:min-h-11", on ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-card text-ink-2 hover:border-brand-300")}>
                        {c}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {items.length ? (
          <section aria-label="Rate the products">
            <h3 className="mb-2 text-sm font-bold text-ink">Rate the products</h3>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
              {items.map((i) => {
                const v = products[i.product_id] ?? 0;
                return (
                  <li key={i.product_id} className="flex items-center gap-3 p-3">
                    <ProductImage image={i.image_url} productName={i.product_name} brand={i.brand_name} packSize={i.pack_label} sizes="56px" className="h-14 w-14 shrink-0 bg-surface" rounded="rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-medium leading-snug text-ink">{i.product_name}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <RatingStars value={v} onChange={(r) => setProducts((p) => ({ ...p, [i.product_id]: r }))} size={24} label={`Rate ${i.product_name}`} showWord={false} />
                        <span className={cn("text-xs font-semibold", v ? (v >= 4 ? "text-brand-700" : v === 3 ? "text-ink-2" : "text-danger") : "text-ink-4")}>{v ? WORDS[v] : i.pack_label ?? ""}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </BottomSheet>
  );
}
