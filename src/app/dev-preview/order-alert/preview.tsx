"use client";
import * as React from "react";
import { OrderAlertView } from "@/components/admin/alerts/order-alerts";
import { RequestAlertView } from "@/components/admin/alerts/request-alerts";
import { AlertDock } from "@/components/admin/alerts/alert-card";
import type { AlertOrder, AlertRequest } from "@/lib/alerts/types";

const BASE: AlertOrder = { id: "00000000-0000-0000-0000-000000000105", order_number: "MD2611001105", status: "confirmed", item_count: 1, total: 3199, payment_method: "cod", payment_status: "cod_pending", delivery_type: "instant", area: "civil line", city: "Merta City", created_at: "2026-11-26T16:40:00Z", promised_at: null };

const REQUEST: AlertRequest = { id: "00000000-0000-0000-0000-000000000007", request_number: "SR-00007", kind: "food_order", customer_name: "Sample Customer", urgency: "asap", created_at: "2026-12-15T06:35:00Z", notification_id: "00000000-0000-0000-0000-000000000008" };

export function AlertPreview({ state }: { state: string }) {
  const [collapsed, setCollapsed] = React.useState(false);
  const [requestCollapsed, setRequestCollapsed] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const [snoozed, setSnoozed] = React.useState<Set<string>>(new Set());
  const upi = state === "upi";
  const o: AlertOrder = upi ? { ...BASE, status: "placed", payment_method: "upi", upi_pending: true, upi_claimed_at: "2026-11-26T16:40:30Z", upi_reference: null } : BASE;
  const count = state === "many" ? 3 : 1;
  const requests = state === "requests" ? 3 : 1;
  const ringer = { sound: state === "locked" ? "locked" : "ready", leader: true, muted: false, unlock: async () => true, claim: () => {} } as const;
  const snooze = (id: string) => setSnoozed((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="min-h-screen bg-surface p-4">
      <p className="text-sm text-ink-3">Preview · order alert popup ({state})</p>
      <AlertDock>
        {["request", "requests", "both"].includes(state) ? (
          <RequestAlertView collapsed={requestCollapsed} setCollapsed={setRequestCollapsed} count={requests} i={index % requests} r={REQUEST} live ringingThis={!snoozed.has(REQUEST.id)} ageSec={13}
            ringer={ringer} muted={snoozed.has(REQUEST.id)} loadError={null} onMute={() => snooze(REQUEST.id)} onGotIt={() => {}} onView={() => {}} step={(by) => setIndex((x) => (x + by + requests) % requests)} />
        ) : null}
        {!["request", "requests"].includes(state) ? (
          <OrderAlertView collapsed={collapsed} setCollapsed={setCollapsed} count={count} live o={o} i={index % count} ageSec={57} ringingThis requireAccept={false}
            ringer={ringer} snoozed={snoozed} loadError={null} busy={null} accept={() => {}} confirmUpi={() => {}} snooze={snooze} setIndex={setIndex} />
        ) : null}
      </AlertDock>
    </div>
  );
}
