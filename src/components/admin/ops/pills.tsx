import { StatusPill, type Tone } from "@/components/admin/kit";
import type { Enums } from "@/types/database";
import type { LiveRider } from "@/lib/data/admin";

/* Words + colour for the people/operations vocabularies (never colour alone). Server-safe. */

const RIDER: Record<Enums<"rider_status">, [string, Tone]> = { active: ["Active", "green"], pending: ["Pending approval", "amber"], suspended: ["Suspended", "red"] };
export function RiderStatusPill({ status }: { status: Enums<"rider_status"> }) {
  const [label, tone] = RIDER[status] ?? [status, "neutral"];
  return <StatusPill tone={tone}>{label}</StatusPill>;
}

export const ROLE_LABEL: Record<Enums<"user_role">, string> = { customer: "Customer", rider: "Rider", admin: "Admin", super_admin: "Super admin" };
const ROLE_TONE: Record<Enums<"user_role">, Tone> = { customer: "neutral", rider: "blue", admin: "violet", super_admin: "violet" };
export function RolePill({ role }: { role: Enums<"user_role"> }) {
  return <StatusPill tone={ROLE_TONE[role] ?? "neutral"}>{ROLE_LABEL[role] ?? role}</StatusPill>;
}

export function ActivePill({ active, activeLabel = "Active", inactiveLabel = "Deactivated" }: { active: boolean; activeLabel?: string; inactiveLabel?: string }) {
  return <StatusPill tone={active ? "green" : "red"}>{active ? activeLabel : inactiveLabel}</StatusPill>;
}

/** The rider's own switch. `finishing` (0078): they chose "go offline after current deliveries" and take no new orders. */
export function OnlinePill({ online, finishing }: { online: boolean; finishing?: boolean }) {
  if (online && finishing) return <StatusPill tone="amber">Finishing, then offline</StatusPill>;
  return <StatusPill tone={online ? "green" : "neutral"}>{online ? "Online" : "Offline"}</StatusPill>;
}

/** What a rider is doing right now, from the assignment they hold and their online switch. */
export type RiderNow = { status: "offered" | "accepted" | "picked_up"; arrived_pickup_at?: string | null; arrived_customer_at?: string | null } | null | undefined;

export function riderNowLabel(online: boolean, now: RiderNow): { label: string; tone: Tone } {
  if (now?.status === "picked_up") return { label: now.arrived_customer_at ? "At the customer" : "Delivering", tone: "blue" };
  // The rider app has no "I am at the warehouse" step any more, so only an older delivery carries `arrived_pickup_at`.
  if (now?.status === "accepted") return { label: now.arrived_pickup_at ? "At the pickup point" : "Accepted · not collected yet", tone: "blue" };
  if (now?.status === "offered") return { label: "Offer waiting for an answer", tone: "amber" };
  return online ? { label: "Online · free", tone: "green" } : { label: "Offline", tone: "neutral" };
}

/** Availability in words plus colour: on a delivery (which step), an offer waiting, online and free, or offline. */
export function RiderNowPill({ online, now, className }: { online: boolean; now?: RiderNow; className?: string }) {
  const { label, tone } = riderNowLabel(online, now);
  return <StatusPill tone={tone} className={className}>{label}</StatusPill>;
}

/**
 * A row of `admin_live_riders()`. `is_online`, `finishing` and `last_seen_at` arrive with 0078, which also
 * lists a rider who is NOT online and still holds a delivery; before it they are undefined, and every row is
 * an online rider.
 */
export type LiveRiderRow = LiveRider & { is_online?: boolean; finishing?: boolean; last_seen_at?: string | null };

/** `rider_unreachable_minutes` when the setting is not there to read: the database's own default. 0 = the check is off. */
export const RIDER_UNREACHABLE_DEFAULT_MIN = 10;

const ms = (v: string | null | undefined) => { const t = v ? new Date(v).getTime() : NaN; return Number.isNaN(t) ? null : t; };
const newest = (...v: (string | null | undefined)[]) => v.map(ms).reduce<number | null>((a, b) => (b != null && (a == null || b > a) ? b : a), null);

/** A rider on a delivery who has gone quiet: nothing at all from the app, or the app checks in and no GPS arrives. */
export type RiderQuiet = { kind: "no_contact" | "no_gps"; minutes: number } | null;

/**
 * The same test the every-minute sweep makes (0079 `_flag_unreachable_riders`), for one rider HOLDING a
 * delivery: no GPS fix for longer than the limit, counted from the accept when that is later (`heldSince`);
 * "no contact" when the app's own check-in (`seenAt`) is that old too. Real timestamps only: with none to
 * count from, it says nothing.
 */
export function riderQuiet(now: number, limitMinutes: number | null | undefined, r: { seenAt?: string | null; gpsAt?: string | null; heldSince?: string | null }): RiderQuiet {
  const limit = limitMinutes ?? RIDER_UNREACHABLE_DEFAULT_MIN;
  if (!(limit > 0)) return null;
  const gps = newest(r.gpsAt, r.heldSince);
  if (gps == null || now - gps < limit * 60_000) return null;
  const contact = newest(r.seenAt, r.gpsAt, r.heldSince) ?? gps;
  return now - contact >= limit * 60_000 ? { kind: "no_contact", minutes: Math.floor((now - contact) / 60_000) } : { kind: "no_gps", minutes: Math.floor((now - gps) / 60_000) };
}

/** The same, as of this moment: for the server-rendered pages (like `timeAgo`, it reads the clock itself). */
export function riderQuietNow(limitMinutes: number | null | undefined, r: Parameters<typeof riderQuiet>[2]): RiderQuiet { return riderQuiet(Date.now(), limitMinutes, r); }

/** "No contact 14 min" (red) or "No GPS 14 min" (amber) for a rider on a delivery; nothing while they are being heard. */
export function RiderQuietPill({ quiet, className }: { quiet: RiderQuiet; className?: string }) {
  if (!quiet) return null;
  return <StatusPill tone={quiet.kind === "no_contact" ? "red" : "amber"} className={className}>{quiet.kind === "no_contact" ? "No contact" : "No GPS"} {quiet.minutes} min</StatusPill>;
}

export const VEHICLE_LABEL: Record<Enums<"vehicle_type">, string> = { bicycle: "Bicycle", bike: "Bike", scooter: "Scooter", auto: "Auto", van: "Van" };
