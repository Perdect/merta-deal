"use client";
import * as React from "react";
import type { AlertPolicy } from "@/lib/alerts/types";
import type { PushConfig } from "@/components/alerts/alert-setup";
import { AlertDock } from "./alert-card";
import { OrderAlerts } from "./order-alerts";
import { RequestAlerts } from "./request-alerts";

/** Everything that rings in the admin: new orders and new service requests, side by side in one corner, on every screen. */
export function AdminAlerts({ userId, push }: { userId: string; push: PushConfig }) {
  const [policy, setPolicy] = React.useState<AlertPolicy | null>(null);
  const [orders, setOrders] = React.useState(0);
  const [requests, setRequests] = React.useState(0);

  // Tab title shows the count so a background tab is noticed.
  const count = orders + requests;
  React.useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = count ? `(${count}) ${base}` : base;
    return () => { document.title = base; };
  }, [count]);

  return (
    <AlertDock>
      <RequestAlerts userId={userId} policy={policy} onCount={setRequests} />
      <OrderAlerts userId={userId} push={push} onPolicy={setPolicy} onCount={setOrders} />
    </AlertDock>
  );
}
