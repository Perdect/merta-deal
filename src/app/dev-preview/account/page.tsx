import { notFound } from "next/navigation";
import { AccountShell } from "@/components/account/account-shell";
import { AccountSection } from "@/components/account/account-section";
import { ServiceRequestsList } from "@/components/account/service-requests-list";
import { NewRequestButton } from "@/components/account/new-request-button";
import type { MyServiceRequestsRead } from "@/lib/data/account";
import type { MyServiceRequest } from "@/lib/service-requests";
import { site } from "@/config/site";

/**
 * Development only (404 in production): the account menu and the Service requests screen with SAMPLE requests,
 * because the real pages need a signed-in customer and the list needs migration 0081. Nothing is read or written.
 * `?view=menu` (default) | `requests` | `empty` | `off` (before the migration) | `failed`.
 */
const at = (daysAgo: number, hour: number) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hour, 15, 0, 0); return d.toISOString(); };
const base = { quantity: null, occasion: null, pickup_location: null, destination: "home", place_name: null, place_detail: null, via_reception: false, recipient_name: null, gift_message: null, preferred_at: null, urgency: "today", notes: null, quoted_charge: null } as const;
const SAMPLE: MyServiceRequest[] = [
  { ...base, id: "s1", request_number: "SR-00042", kind: "gift_order", status: "new", item_type: "Birthday gift hamper with chocolates", occasion: "Birthday", drop_location: "Civil Line, Merta City", recipient_name: "Sample receiver", gift_message: "Happy birthday!", urgency: "scheduled", preferred_at: at(-2, 18), created_at: at(0, 10), updated_at: at(0, 10) },
  { ...base, id: "s2", request_number: "SR-00039", kind: "cake_order", status: "confirmed", item_type: "1 kg eggless chocolate cake with name", occasion: "Anniversary", quantity: "1", drop_location: "Gandhi Chowk, Merta City", quoted_charge: 650, created_at: at(1, 16), updated_at: at(1, 17) },
  { ...base, id: "s3", request_number: "SR-00031", kind: "bulk_quote", status: "contacted", item_type: "Sweet boxes for a function", quantity: "About 50 boxes", drop_location: "Station Road, Merta City", notes: "Half kg boxes", created_at: at(3, 12), updated_at: at(2, 11) },
  { ...base, id: "s4", request_number: "SR-00020", kind: "sweets_order", status: "completed", item_type: "Kaju Katli 1 kg", drop_location: "Civil Line, Merta City", quoted_charge: 900, created_at: at(12, 9), updated_at: at(12, 13) },
  { ...base, id: "s5", request_number: "SR-00012", kind: "gift_order", status: "cancelled", item_type: "Flower bouquet", drop_location: "Civil Line, Merta City", created_at: at(20, 15), updated_at: at(20, 18) },
];

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { view = "menu" } = await searchParams;
  const self = "/dev-preview/account";
  const read: MyServiceRequestsRead = view === "off" ? { state: "not_migrated" } : view === "failed" ? { state: "error" } : { state: "on", requests: view === "empty" ? [] : SAMPLE };
  const root = view === "menu";
  // The real form, but `sample`: it can be filled in and nothing is sent.
  const start = { whatsapp: site.supportPhone, phone: site.supportPhone, tel: `tel:${site.supportPhone.replace(/[^\d+]/g, "")}`, initial: { name: "Sample Customer", phone: "9800000000" }, sample: true };
  return (
    <div className="min-h-dvh bg-surface">
      <p className="bg-warning-50 px-3 py-1.5 text-center text-xs font-semibold text-ink-2">Demo on this computer only: sample name and sample requests, not live.</p>
      <AccountShell name="Sample Customer" phone="9800000000" avatarUrl={null} walletBalance={0} isGuest={false} workspace={[]}
        preview={{ root, current: root ? "/account" : "/account/requests", hrefs: { "/account/requests": `${self}?view=requests`, "/account/profile": `${self}?view=menu` } }}>
        <AccountSection title="Service requests" back={`${self}?view=menu`} action={<NewRequestButton {...start} />}>
          <ServiceRequestsList read={read} phone={site.supportPhone} whatsapp={site.supportPhone} start={<NewRequestButton variant="button" {...start} />} />
        </AccountSection>
      </AccountShell>
    </div>
  );
}
