import type { Metadata } from "next";
import { getSessionUser } from "@/lib/supabase/server";
import { getMyProfile, getMyServiceRequests } from "@/lib/data/account";
import { getPublicSettings } from "@/lib/data/catalog";
import { AccountSection } from "@/components/account/account-section";
import { ServiceRequestsList } from "@/components/account/service-requests-list";
import { NewRequestButton } from "@/components/account/new-request-button";
import { waDigits } from "@/lib/service-requests";
import { site } from "@/config/site";

export const metadata: Metadata = { title: "Service requests", robots: { index: false } };
export const dynamic = "force-dynamic";

/** The customer's own gift, cake, sweets, bulk and delivery requests and what became of each (0081). */
export default async function ServiceRequestsPage() {
  const user = await getSessionUser();
  if (!user) return null; // the account layout shows the login prompt
  const [read, settings, profile] = await Promise.all([getMyServiceRequests(), getPublicSettings(), getMyProfile()]);
  const text = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim() : fallback);
  const phone = text(settings.support_phone, site.supportPhone);
  const whatsapp = waDigits(settings.support_whatsapp);
  const start = { whatsapp, phone, tel: `tel:${phone.replace(/[^\d+]/g, "")}`, initial: { name: profile?.full_name, phone: profile?.phone } };
  return (
    <AccountSection title="Service requests" action={<NewRequestButton {...start} />}>
      <ServiceRequestsList read={read} phone={phone} whatsapp={whatsapp} start={<NewRequestButton variant="button" {...start} />} />
    </AccountSection>
  );
}
