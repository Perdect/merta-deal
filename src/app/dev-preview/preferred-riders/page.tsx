import { notFound } from "next/navigation";
import { PortalTheme } from "@/components/shared/portal-theme";
import { PreferredRidersPanel } from "@/components/admin/dispatch/preferred-riders";
import type { PreferredRidersState } from "@/lib/data/dispatch";

/**
 * Development only (404 in production): Admin → Riders → Preferred riders with made-up riders, so the
 * panel can be checked at phone and desktop widths without a staff sign-in. Save reaches the server
 * action, which refuses anyone who is not a signed-in admin, so nothing is written from here.
 *   ?state=empty | off | missing | error
 */
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const rider = (n: number, name: string, online: boolean, active: number, position: number | null) => ({ id: uid(n), name, phone: `90000000${String(n).padStart(2, "0")}`, status: "active" as const, is_online: online, active_count: active, can_take: online && active < 2, preferred: position !== null, position });

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state } = await searchParams;
  const riders = [rider(1, "Sample rider A", true, 0, 1), rider(2, "Sample rider B", true, 2, 2), rider(3, "Sample rider C", false, 0, 3), rider(4, "Sample rider D", true, 1, null), rider(5, "Sample rider E", false, 0, null)];
  const data: PreferredRidersState = state === "missing" ? { state: "not_migrated" } : state === "error" ? { state: "error", message: "sample" }
    : { state: "on", data: { enabled: state !== "off", offer_seconds: 0, normal_offer_seconds: 180, max_active: 2, riders: state === "empty" ? riders.map((r) => ({ ...r, preferred: false, position: null })) : riders } };
  return (
    <div className="theme-admin min-h-dvh bg-surface p-4 text-ink">
      <PortalTheme portal="admin" />
      <div className="mx-auto max-w-2xl"><PreferredRidersPanel state={data} /></div>
    </div>
  );
}
