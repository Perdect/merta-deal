import { notFound } from "next/navigation";
import Link from "next/link";
import { PortalTheme } from "@/components/shared/portal-theme";
import { RiderDeletionForm } from "@/components/rider-account/rider-deletion-form";
import { RiderDeletionPanel } from "@/components/admin/rider-deletion/deletion-requests";
import type { RiderDeletionRead } from "@/lib/data/rider-deletion";
import type { RiderDeletionPlan, RiderDeletionRequest } from "@/types/app";

/**
 * Development only (404 in production): the rider account deletion screens (0084) with made-up rows, since
 * the real ones need the migration and a staff sign-in. Everything runs in its `sample` mode: buttons change
 * the screen or say "nothing is sent", and no request reaches the server.
 *   ?view=form (default) | form-days | form-sent | form-error | form-off | admin | admin-empty | admin-off | admin-error
 * The rider app's own sheet is on /dev-preview/rider?state=profile-delete (and -blocked, -requested, -pending, -rejected, -off).
 */
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const KEEP: RiderDeletionPlan["keep"] = { assignments: 212, earnings: 208, payouts: 9, cash_handovers: 31, cash_collections: 164, delivery_photos: 12, ratings: 47 };
const REMOVE: RiderDeletionPlan["remove"] = { gps_points: 18340, notifications: 96, push_subscriptions: 2, addresses: 0, applications: 1 };
const base = (n: number, over: Partial<RiderDeletionRequest>): RiderDeletionRequest => ({
  id: uid(n), source: "web", status: "pending", name: "Sample Rider", contact_masked: "******0001", contact_kind: "mobile", reason: null, matched_by: "auto", created_at: ago(40),
  partner: { id: uid(100 + n), name: "Sample Rider", phone: "9000000001", status: "active", deleted: false }, typed_matches_registered: true,
  verified_at: null, verified_via: null, verification_note: null, verified_by_name: null, started_at: null, processed_at: null, processed_by_name: null,
  rejected_at: null, reject_reason: null, cancelled_at: null, plan: { blockers: [], keep: KEEP, remove: REMOVE }, summary: null, ...over,
});
const REQUESTS: RiderDeletionRequest[] = [
  base(1, { name: "Sample Rider One", reason: "Moving to another city", created_at: ago(25) }),
  base(2, { name: "Name Typed In Form", contact_masked: "t***@example.com", contact_kind: "email", partner: null, matched_by: null, typed_matches_registered: null, plan: null, created_at: ago(90) }),
  base(3, { name: "Sample Rider Three", source: "app", status: "verified", matched_by: "session", contact_masked: null, contact_kind: null, typed_matches_registered: null, verified_via: "app_session", verified_at: ago(300), created_at: ago(300),
    plan: { keep: KEEP, remove: REMOVE, blockers: [
      { code: "cash_due", amount: 1240, message: "\u20B91240.00 of collected money is still to be handed over (record the hand-over first)." },
      { code: "unpaid_earnings", amount: 380, count: 12, message: "\u20B9380.00 of earnings (12 entries) is not paid out yet (create and settle the payout first)." }] } }),
  base(4, { name: "Sample Rider Four", status: "processing", verified_via: "call_registered_number", verified_at: ago(1500), verified_by_name: "Sample Admin", verification_note: "Called at 4 pm, he confirmed he wants the account deleted.", started_at: ago(1400), created_at: ago(1600) }),
  base(5, { name: "Deleted rider 4F2A9C01", status: "completed", contact_masked: null, contact_kind: null, typed_matches_registered: null, partner: { id: uid(105), name: "Deleted rider 4F2A9C01", phone: null, status: "suspended", deleted: true },
    verified_via: "in_person", verified_at: ago(4500), processed_at: ago(4300), processed_by_name: "Sample Admin", plan: null, created_at: ago(4600),
    summary: { mode: "erased", label: "Deleted rider 4F2A9C01", kept: KEEP, files: { to_remove: [{ bucket: "avatars", path: `${uid(205)}/face.jpg` }], removed: [], left: [{ bucket: "avatars", path: `${uid(205)}/face.jpg` }] } } }),
  base(6, { name: "Someone Else", status: "rejected", partner: null, matched_by: null, typed_matches_registered: null, plan: null, rejected_at: ago(6000), reject_reason: "Could not reach anyone on the registered number; not sent by the rider.", created_at: ago(6100) }),
  base(7, { name: "Sample Rider Seven", source: "app", status: "cancelled", contact_masked: null, contact_kind: null, typed_matches_registered: null, verified_via: "app_session", cancelled_at: ago(8000), plan: null, created_at: ago(8100) }),
];
const riders = [1, 2, 3, 4].map((n) => ({ id: uid(100 + n), name: `Sample Rider ${n}`, phone: `900000000${n}`, status: "active" }));
const counts = REQUESTS.reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});

const VIEWS = ["form", "form-days", "form-sent", "form-error", "form-off", "admin", "admin-empty", "admin-off", "admin-error"] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { view = "form" } = await searchParams;
  const admin: RiderDeletionRead | null =
    view === "admin" ? { state: "on", data: { days: 0, requests: REQUESTS, counts, riders } }
    : view === "admin-empty" ? { state: "on", data: { days: 7, requests: [], counts: {}, riders } }
    : view === "admin-off" ? { state: "not_migrated" }
    : view === "admin-error" ? { state: "error", message: "sample" }
    : null;
  return (
    <div className="min-h-dvh bg-surface">
      <nav aria-label="Preview states" className="flex flex-wrap gap-x-3 gap-y-1 border-b border-line bg-card px-4 py-2 text-xs">
        <span className="font-semibold text-ink">Preview, sample data, nothing is sent:</span>
        {VIEWS.map((v) => <Link key={v} href={`?view=${v}`} className={v === view ? "font-bold text-ink underline" : "text-ink-2 hover:underline"}>{v}</Link>)}
      </nav>
      {admin ? (
        <div className="theme-admin mx-auto max-w-5xl p-4"><PortalTheme portal="admin" /><RiderDeletionPanel state={admin} sample /></div>
      ) : (
        <div className="theme-rider mx-auto max-w-xl p-4">
          <PortalTheme portal="rider" />
          <RiderDeletionForm key={view} switchedOn={view !== "form-off"} days={view === "form-days" ? 7 : 0} sample initialState={view === "form-sent" ? "sent" : view === "form-error" ? "error" : undefined} />
        </div>
      )}
    </div>
  );
}
