"use client";
import * as React from "react";
import { OrderAlertView } from "@/components/admin/alerts/order-alerts";
import type { AlertOrder } from "@/lib/alerts/types";

const BASE: AlertOrder = { id: "00000000-0000-0000-0000-000000000105", order_number: "MD2611001105", status: "confirmed", item_count: 1, total: 3199, payment_method: "cod", payment_status: "cod_pending", delivery_type: "instant", area: "civil line", city: "Merta City", created_at: "2026-11-26T16:40:00Z", promised_at: null };

export function AlertPreview({ state }: { state: string }) {
  const [collapsed, setCollapsed] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const [snoozed, setSnoozed] = React.useState<Set<string>>(new Set());
  const upi = state === "upi";
  const o: AlertOrder = upi ? { ...BASE, status: "placed", payment_method: "upi", upi_pending: true, upi_claimed_at: "2026-11-26T16:40:30Z", upi_reference: null } : BASE;
  const count = state === "many" ? 3 : 1;
  return (
    <div className="min-h-screen bg-surface p-4">
      <p className="text-sm text-ink-3">Preview · order alert popup ({state})</p>
      <OrderAlertView collapsed={collapsed} setCollapsed={setCollapsed} count={count} live o={o} i={index % count} ageSec={57} ringingThis requireAccept={false}
        ringer={{ sound: state === "locked" ? "locked" : "ready", leader: true, muted: false, unlock: async () => true, claim: () => {} }}
        snoozed={snoozed} loadError={null} busy={null} accept={() => {}} confirmUpi={() => {}}
        snooze={(id) => setSnoozed((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })} setIndex={setIndex} />
    </div>
  );
}
