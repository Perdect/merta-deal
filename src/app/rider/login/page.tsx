import type { Metadata, Viewport } from "next";
import { StaffLogin } from "@/components/auth/staff-login";
import { RiderFrame } from "@/components/rider/rider-frame";
import { getSessionUser } from "@/lib/supabase/server";
import { riderAppMetadata, riderLoginViewport } from "@/components/pwa/rider-app";

/** The rider app's own manifest, name and orange icons: someone who installs from the sign-in screen gets the rider app, not the shop. */
export const metadata: Metadata = { title: "Delivery partner login", robots: { index: false, follow: false }, ...riderAppMetadata };
/** Same orange status bar as the rider app, so the sign-in screen already looks like it. */
export const viewport: Viewport = riderLoginViewport;
export const dynamic = "force-dynamic";

/** Delivery partner sign-in. proxy.ts sends signed-out (or guest) visits to /rider/* here with ?next=. */
export default async function RiderLoginPage({ searchParams }: { searchParams: Promise<{ next?: string; denied?: string; signed_out?: string }> }) {
  const sp = await searchParams;
  const denied = sp.denied === "1";
  const user = denied ? await getSessionUser() : null;
  // The same app frame as the signed-in screens: full screen on a phone, one phone-width column on anything wider.
  return <RiderFrame><StaffLogin portal="rider" next={sp.next} denied={denied} signedOut={sp.signed_out === "1"} signedInAs={user ? user.fullName ?? user.phone ?? "another account" : null} /></RiderFrame>;
}
