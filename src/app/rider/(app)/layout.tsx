import type { Metadata, Viewport } from "next";
import { getMyProfile } from "@/lib/data/account";
import type { RiderLang } from "@/lib/rider-i18n";
import { redirect } from "next/navigation";
import { getStaffAccess } from "@/lib/supabase/server";
import { getMyRiderProfileState, getRiderStanding, hasActiveDelivery } from "@/lib/data/rider";
import { RiderShell } from "@/components/rider/rider-shell";
import { RiderFrame } from "@/components/rider/rider-frame";
import { RiderGate } from "@/components/rider/rider-gate";
import { PortalTheme } from "@/components/shared/portal-theme";
import { SessionGuard } from "@/components/auth/session-guard";
import { CheckingSignIn, SignInChecked } from "@/components/auth/checking-sign-in";
import { env, isPushConfigured } from "@/lib/env";
import { riderAppMetadata, riderAppViewport } from "@/components/pwa/rider-app";

/** Orange address bar / title bar for the rider app (the colour of its top bar); the rest mirrors the root viewport. */
export const viewport: Viewport = riderAppViewport;

export const metadata: Metadata = {
  title: { default: "Delivery partner", template: "%s · Delivery partner | Merta Deal" },
  robots: { index: false, follow: false },
  // The rider app installs on its own (scope /rider, its own orange icons) so the home-screen icon opens the
  // rider screens, not the shop, and cannot be mistaken for the shop's green icon beside it.
  ...riderAppMetadata,
};

/**
 * Delivery partner PWA frame (orange theme; see `.theme-rider`). No DashboardShell here: this is a one-handed phone app with a
 * compact top bar, the screen and a tab bar, shown as one phone-width column on wider screens (`RiderFrame`). A signed-in account without a delivery_partners row sees
 * `RiderGate` (sign in to the partner account it already has, the state of its application, or apply); a pending partner sees the pending status in the app.
 * Guest sessions are sent to the delivery partner login. Data access is enforced by the rider RPCs.
 */
export default async function RiderLayout({ children }: { children: React.ReactNode }) {
  // Signed out (or a guest session) goes to the partner login. "Could not check" does not: see getStaffAccess.
  const access = await getStaffAccess("rider");
  if (access.state === "unsure") return <div className="theme-rider contents"><PortalTheme portal="rider" /><CheckingSignIn portal="rider" /></div>;
  if (access.state === "signed_out") redirect("/rider/login");
  if (access.state === "denied") redirect("/rider/login?denied=1");
  const user = access.user;
  const { rider, failed } = await getMyRiderProfileState();
  if (failed) return <div className="theme-rider contents"><PortalTheme portal="rider" /><CheckingSignIn portal="rider" /></div>;
  // No partner record on THIS account is not "a new applicant": see RiderGate. The record is always looked
  // up by the signed-in user's id; the standing only says whether one exists on another sign-in of theirs.
  if (!rider) return <div className="theme-rider contents"><PortalTheme portal="rider" /><SessionGuard userId={user.id} /><RiderFrame><RiderGate name={user.fullName} standing={await getRiderStanding()} /></RiderFrame></div>;
  const [active, profile] = await Promise.all([hasActiveDelivery(rider.id), getMyProfile()]);
  const prefs = (profile?.preferences && typeof profile.preferences === "object" && !Array.isArray(profile.preferences) ? profile.preferences : {}) as { language?: string };
  const initialLang: RiderLang = prefs.language === "hi" ? "hi" : "en";
  return (
    <div className="theme-rider contents">
      <PortalTheme portal="rider" />
      <SessionGuard userId={user.id} />
      <SignInChecked />
      <RiderShell user={{ id: user.id, name: user.fullName, avatarUrl: user.avatarUrl }} rider={rider} initialActive={active} initialLang={initialLang} push={{ configured: isPushConfigured(), vapidPublicKey: env.vapidPublicKey }}>
        {children}
      </RiderShell>
    </div>
  );
}
