"use client";
import * as React from "react";
import { useCartStore } from "@/stores/cart-store";
import { FreeDeliveryToast } from "@/components/shop/free-delivery-toast";
import type { CartSummary } from "@/types/app";

const base = { empty: false, items: [], item_count: 3, issues: [], mrp_total: 0, item_savings: 0, coupon: null, coupon_discount: 0, express_fee: 0, platform_fee: 0, tax: 0, tax_rate: 0, free_delivery_threshold: 199, min_order_amount: 0, meets_min_order: true, address: null, zone: null, serviceable: true, service_message: null, eta_min_minutes: 30, eta_max_minutes: 35, distance_km: 1, delivery_type: "standard" } as unknown as CartSummary;

/** Below the threshold, then over it: the toast plays once. "Again" replays it. Nothing is read or written. */
export function Preview() {
  const setSummary = useCartStore((s) => s.setSummary);
  const run = React.useCallback(() => {
    setSummary({ ...base, subtotal: 150, delivery_fee: 30, delivery_fee_waived: 0, free_delivery_gap: 49, total: 180 });
    setTimeout(() => setSummary({ ...base, subtotal: 230, delivery_fee: 0, delivery_fee_waived: 30, free_delivery_gap: 0, total: 230 }), 700);
  }, [setSummary]);
  React.useEffect(() => { run(); }, [run]);
  return (
    <div className="p-6">
      <p className="text-sm text-ink-2">Preview: a cart going from ₹150 to ₹230 with free delivery above ₹199 and a ₹30 fee.</p>
      <button type="button" onClick={run} className="mt-3 rounded-lg border border-line px-3 py-2 text-sm font-semibold">Again</button>
      <FreeDeliveryToast />
    </div>
  );
}
