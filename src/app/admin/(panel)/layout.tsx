import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { getStaffAccess } from "@/lib/supabase/server";
import { getAdminNotifications } from "@/lib/data/admin";
import { getLiveCounts } from "@/lib/data/admin-dashboard";
import { AdminShell } from "@/components/admin/kit/shell";
import { PortalTheme } from "@/components/shared/portal-theme";
import { SessionGuard } from "@/components/auth/session-guard";
import { CheckingSignIn, SignInChecked } from "@/components/auth/checking-sign-in";
import { env, isPushConfigured } from "@/lib/env";
import { adminAppMetadata, adminAppViewport } from "@/components/pwa/admin-app";

// The admin installs as its own app (manifest scope /admin, blue icon and title bar), apart from the shop and the rider app.
export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin | Merta Deal" }, robots: { index: false, follow: false }, ...adminAppMetadata };
export const viewport: Viewport = adminAppViewport;
export const dynamic = "force-dynamic";

/**
 * Admin frame (blue theme). proxy.ts already gates /admin; this re-checks on the server — role, active
 * account, and the database's own is_admin() — so a stale cookie or a deactivated admin never renders
 * admin data. Every admin server action and admin RPC checks again.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Everything the frame needs starts at once. The counts are RLS-protected and return nothing for a
  // non-admin, and nothing renders until the checks below have passed.
  const [access, { unread }, live] = await Promise.all([
    getStaffAccess("admin"), getAdminNotifications(1), getLiveCounts().catch(() => null),
  ]);
  // "Could not check" is not a sign-out: it used to show the login page (see getStaffAccess).
  if (access.state === "unsure") return <div className="theme-admin contents"><PortalTheme portal="admin" /><CheckingSignIn portal="admin" /></div>;
  if (access.state === "signed_out") redirect("/admin/login");
  if (access.state === "denied") redirect("/admin/login?denied=1");
  const user = access.user;
  return (
    <div className="theme-admin contents">
      <PortalTheme portal="admin" />
      <SessionGuard userId={user.id} />
      <SignInChecked />
      <AdminShell user={{ name: user.fullName, email: user.email, role: user.role, avatarUrl: user.avatarUrl }} userId={user.id} unread={unread} counts={live?.badges ?? null} push={{ configured: isPushConfigured(), vapidPublicKey: env.vapidPublicKey }}>
        {children}
      </AdminShell>
    </div>
  );
}
