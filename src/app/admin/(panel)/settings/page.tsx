import type { Metadata } from "next";
import Link from "next/link";
import { getSettings } from "@/lib/data/admin";
import { integrationStatus } from "@/lib/env";
import { SettingsForm, type SettingsGroup } from "@/components/admin/settings-editor";
import { AdminPageHeader, Panel, ErrorBlock, StatusPill } from "@/components/admin/kit";
import { TimingPolicyPanel } from "@/components/admin/orders-sla/timing-policy";
import { StoreLocationPanel } from "@/components/admin/store-location";
import { LocalitiesPanel } from "@/components/admin/localities-panel";

export const metadata: Metadata = { title: "Settings" };

const GROUP_META: Record<string, { title: string; description: string; order: number }> = {
  general: { title: "Brand and support", description: "Name, tagline, how customers reach you, your street address, FSSAI number and Google Business Profile (shown on the service pages once filled in), and your Facebook, Instagram and LinkedIn pages.", order: 1 },
  business: { title: "Business", description: "Opening hours, the pickup point riders collect from, and membership.", order: 2 },
  fees: { title: "Fees and taxes", description: "Platform fee and GST on fees.", order: 3 },
  payments: { title: "Payments", description: "Turn cash on delivery and online payments on or off (online also needs Razorpay keys).", order: 4 },
  delivery: { title: "Delivery", description: "Fallback fees, ETAs, scheduled slots, dispatch and rider pay. Zones can override these per area.", order: 5 },
  orders: { title: "Orders", description: "Automatic confirmation, the active-order capacity limit, scan-only handover, the customer approval window for unavailable items, per-product limits and OTP attempts.", order: 6 },
  order_timing: { title: "Order timing and delays", description: "How long each stage may take before an order counts as late, who is told, when a late order is flagged for a decision, and the two automatic-cancellation switches. 0 minutes turns a target off. Checked every minute by the housekeeping job; nothing here needs a page to be open.", order: 6.5 },
  alerts: { title: "Order alerts", description: "How long a new order rings, reminder and escalation times for unaccepted orders, and the no-rider alert. Sound and push are enabled per device under Notifications.", order: 7 },
  rewards: { title: "Rewards", description: "Loyalty points.", order: 8 },
  finance: { title: "Finance", description: "Packaging and gateway fee estimates for the profit report, and who may see purchase costs.", order: 8.5 },
  marketing: { title: "Marketing, referrals and QR links", description: "Referral program rules (free deliveries for inviter and invitee, expiry) and the editable short links behind printed QR codes.", order: 9 },
};
/** Order timing reads top to bottom as the order's own journey, then who is told, then the cancellation switches (other groups stay alphabetical). */
const ORDER_TIMING_KEYS = ["order_sla_enabled", "order_sla_payment_check_minutes", "order_sla_accept_minutes", "order_sla_packing_minutes", "order_sla_rider_wait_minutes", "order_sla_delivery_minutes", "order_sla_alert_admins", "order_sla_alert_rider", "order_sla_customer_delay_minutes", "order_sla_customer_review_notice", "order_sla_payment_reminder_minutes", "order_sla_review_minutes", "order_sla_stale_minutes", "order_auto_cancel_unpaid", "order_auto_cancel_unaccepted", "order_auto_cancel_unaccepted_minutes"];
function inOrder<T extends { key: string }>(group: string, rows: T[]): T[] {
  if (group !== "order_timing") return rows;
  const at = (k: string) => { const i = ORDER_TIMING_KEYS.indexOf(k); return i < 0 ? ORDER_TIMING_KEYS.length : i; };
  return [...rows].sort((a, b) => at(a.key) - at(b.key));
}
const titleCase = (g: string) => g.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default async function AdminSettingsPage() {
  const settings = await getSettings();
  // Edited in their own panels: the localities list, and the preferred riders (a list of rider ids nobody
  // should type by hand; Riders -> Preferred riders saves it through its own audited function).
  const OWN_PANEL = new Set(["service_localities", "dispatch_preferred_riders", "dispatch_preferred_enabled", "dispatch_preferred_offer_seconds"]);
  const listed = settings.filter((s) => !OWN_PANEL.has(s.key));
  const groups: SettingsGroup[] = [...new Set(listed.map((s) => s.group))]
    .sort((a, b) => (GROUP_META[a]?.order ?? 99) - (GROUP_META[b]?.order ?? 99) || a.localeCompare(b))
    .map((g) => ({ id: g, title: GROUP_META[g]?.title ?? titleCase(g), description: GROUP_META[g]?.description, settings: inOrder(g, listed.filter((s) => s.group === g)) }));
  const integrations = integrationStatus();

  const aside = (
    <>
    <StoreLocationPanel value={settings.find((s) => s.key === "pickup_point")?.value} />
    <LocalitiesPanel value={settings.find((s) => s.key === "service_localities")?.value} center={(() => { const v = settings.find((s) => s.key === "pickup_point")?.value as { lat?: unknown; lng?: unknown } | undefined; return v && typeof v.lat === "number" && typeof v.lng === "number" ? { lat: v.lat, lng: v.lng } : null; })()} />
    <TimingPolicyPanel settings={settings} />
    {settings.some((s) => s.key === "dispatch_preferred_riders") ? (
      <Panel title="Preferred riders" description="Which riders are offered a packed order first, and in what order.">
        <Link href="/admin/riders#preferred" className="text-sm font-semibold text-brand-700 hover:underline">Choose preferred riders</Link>
      </Panel>
    ) : null}
    <Panel title="Integrations" description="Read-only. Set the environment variables and redeploy." actions={<Link href="/setup" className="text-xs font-semibold text-brand-700 hover:underline">Setup guide</Link>} flush>
      <ul className="divide-y divide-line border-t border-line">
        {integrations.map((i) => (
          <li key={i.key} className="px-4 py-3 sm:px-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-ink">{i.label}</p>
              <StatusPill tone={i.configured ? "green" : "neutral"}>{i.configured ? "Connected" : "Not set up"}</StatusPill>
            </div>
            <p className="mt-0.5 text-xs text-ink-3">{i.note}</p>
            {!i.configured ? <p className="mt-1.5 flex flex-wrap gap-1">{i.envVars.map((v) => <code key={v} className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-2">{v}</code>)}</p> : null}
          </li>
        ))}
      </ul>
    </Panel>
    </>
  );

  return (
    <>
      <AdminPageHeader title="Settings" description="Business rules live here, not in code. Changes apply from the next cart calculation and every change is audited." />
      {groups.length ? <SettingsForm groups={groups} aside={aside} /> : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <ErrorBlock title="No settings found" description="The settings table is empty or couldn't be read. Run the database migrations and seed, then retry." retryHref="/admin/settings" />
          {aside}
        </div>
      )}
    </>
  );
}
