"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { friendlyError } from "@/lib/utils";
import { deliverPendingPush } from "@/lib/notifications/deliver";
import { deliverRiderAlerts } from "@/lib/notifications/rider-alerts";
import { site } from "@/config/site";
import type { ActionResult } from "./cart";
import type { RiderDeletionFile, RiderDeletionMine, RiderDeletionPlan, RiderDeletionStatus, RiderDeletionSummary, RiderDeletionVerifyMethod } from "@/types/app";

/**
 * Delivery partner account deletion (migration 0084). Three callers:
 *   the public page `/rider-delete-account`  → `submitRiderDeletionRequestAction` (no account)
 *   the rider app's Profile                   → `riderDeletionStateAction`, `riderRequestDeletionAction`, `riderCancelDeletionAction`
 *   Admin → Riders → Deletion requests        → match, verify, start, reject, delete, remove files
 * Everything is decided in the database; these only pass the call on and say what it answered. On a
 * database without 0084 every one of them says deletion requests are not switched on yet and gives the
 * support email: nothing is ever reported as received or deleted when it was not.
 */

/** The 0084 functions are not in the generated types until they are regenerated. */
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
type RpcError = { message: string; code?: string } | null;

const isMissing = (e: RpcError) => !!e && (e.code === "PGRST202" || e.code === "42883" || /could not find the function|function .* does not exist|schema cache/i.test(e.message ?? ""));
const NOT_ON_PUBLIC = `Deletion requests on this page are not switched on yet. Please email ${site.supportEmail} from your registered email address, or with your registered mobile number, and we will take it from there.`;
const NOT_ON_STAFF = "Deletion requests are not switched on in the database yet (migration 0084 is not applied).";

async function rpcClient() {
  const supabase = await createClient();
  return { supabase, rpc: supabase.rpc.bind(supabase) as unknown as Rpc };
}
/** Admin alerts written by these calls go out by push once the answer is on its way (the every-minute cron is behind it). */
const pushAdminAlert = () => after(() => deliverPendingPush(20, { onlyTypes: ["rider_deletion"] }).catch(() => undefined));

/* ------------------------------------------------------------------------------------------------
 * Public page: no account, no app
 * ---------------------------------------------------------------------------------------------- */

export type RiderDeletionRequestInput = { name: string; contact: string; reason?: string; confirm: boolean };

const publicSchema = z.object({
  name: z.string().trim().min(2, "Enter your name as it is on your delivery partner account.").max(80, "That name is too long."),
  contact: z.string().trim().min(1, "Enter your registered mobile number or your sign-in email address.").max(120, "That is too long."),
  reason: z.string().trim().max(500, "Please keep the reason under 500 characters.").optional(),
  confirm: z.literal(true, { message: "Tick the box to confirm that you want your delivery partner account deleted." }),
}).superRefine((v, ctx) => {
  if (v.contact.includes("@")) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.contact)) ctx.addIssue({ code: "custom", message: "Enter a valid email address, or your 10-digit mobile number.", path: ["contact"] });
  } else if (!/^[6-9]\d{9}$/.test(v.contact.replace(/\D/g, "").slice(-10)) || v.contact.replace(/\D/g, "").length > 12) {
    ctx.addIssue({ code: "custom", message: "Enter your registered 10-digit mobile number, or your sign-in email address.", path: ["contact"] });
  }
});

/**
 * A deletion request from the public page. The database answers the same thing whether or not a delivery
 * partner matched what was typed (so the page cannot be used to find out who rides for the shop), and the
 * page therefore says "received", never "account found". `received: false` only for the honeypot.
 */
export async function submitRiderDeletionRequestAction(input: RiderDeletionRequestInput, honeypot: string): Promise<ActionResult<{ received: boolean }>> {
  // Bots fill every field. Answer as a person would be answered and keep nothing.
  if (honeypot) return { ok: true, data: { received: false } };
  const parsed = publicSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const { name, contact, reason } = parsed.data;
  const { rpc } = await rpcClient();
  const { error } = await rpc("submit_rider_deletion_request", { p_name: name, p_contact: contact, p_reason: reason || null });
  if (isMissing(error)) return { ok: false, error: NOT_ON_PUBLIC };
  if (error) return { ok: false, error: friendlyError(error) };
  pushAdminAlert();
  return { ok: true, data: { received: true } };
}

/* ------------------------------------------------------------------------------------------------
 * Rider app
 * ---------------------------------------------------------------------------------------------- */

const UNSUPPORTED: RiderDeletionMine = { supported: false, active: 0, days: 0, request: null };

function mine(data: unknown): RiderDeletionMine {
  const d = (data ?? {}) as Partial<RiderDeletionMine>;
  const r = d.request ?? null;
  return {
    supported: d.supported !== false,
    active: Number(d.active ?? 0) || 0,
    days: Math.max(0, Math.floor(Number(d.days ?? 0) || 0)),
    request: r && typeof r === "object" && r.id ? { id: String(r.id), status: r.status as RiderDeletionStatus, source: r.source === "app" ? "app" : "web", created_at: String(r.created_at ?? ""), open: r.open === true, reject_reason: r.reject_reason ?? null } : null,
  };
}

/** The signed-in rider's own deletion request, read when the Profile opens. `supported: false` before 0084. */
export async function riderDeletionStateAction(): Promise<ActionResult<RiderDeletionMine>> {
  const { rpc } = await rpcClient();
  const { data, error } = await rpc("rider_my_account_deletion");
  if (isMissing(error)) return { ok: true, data: UNSUPPORTED };
  if (error) return { ok: false, error: friendlyError(error) };
  return { ok: true, data: mine(data) };
}

export type RiderDeletionAsk = { ok: true; data: RiderDeletionMine } | { ok: false; error: string; code?: "ACTIVE_DELIVERIES" | "NOT_SUPPORTED" };

/**
 * "Delete my account" from the app. The session is the proof of identity, so the request is recorded as
 * verified; the database refuses while a delivery is in hand (`ACTIVE_DELIVERIES`), sets the rider offline
 * and closes open requests. Nothing is deleted here: staff settle cash and payouts and then delete.
 */
export async function riderRequestDeletionAction(reason: string, confirm: boolean): Promise<RiderDeletionAsk> {
  if (confirm !== true) return { ok: false, error: "Tick the box to confirm that you want your account deleted." };
  const parsed = z.string().trim().max(500).safeParse(reason ?? "");
  if (!parsed.success) return { ok: false, error: "Please keep the reason under 500 characters." };
  const { rpc } = await rpcClient();
  const { error } = await rpc("rider_request_account_deletion", { p_reason: parsed.data || null });
  if (isMissing(error)) return { ok: false, error: NOT_ON_STAFF, code: "NOT_SUPPORTED" };
  // The database's own sentence: friendlyError's wording for this code is about going offline.
  if (error && /ACTIVE_DELIVERIES/.test(error.message ?? "")) return { ok: false, code: "ACTIVE_DELIVERIES", error: error.message.replace(/^.*ACTIVE_DELIVERIES:\s*/, "").trim() || "You have active deliveries. Complete all deliveries before asking to delete your account." };
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/rider");
  pushAdminAlert();
  // Requests that were open for this rider were closed and offered to others: those riders are alerted.
  after(() => deliverRiderAlerts().catch(() => undefined));
  const { data } = await rpc("rider_my_account_deletion");
  return { ok: true, data: mine(data) };
}

/** "Cancel request": the rider changed their mind. Works until staff have deleted the account. */
export async function riderCancelDeletionAction(): Promise<ActionResult<RiderDeletionMine & { cancelled: boolean }>> {
  const { rpc } = await rpcClient();
  const { data, error } = await rpc("rider_cancel_account_deletion");
  if (isMissing(error)) return { ok: true, data: { ...UNSUPPORTED, cancelled: false } };
  if (error) return { ok: false, error: friendlyError(error) };
  const cancelled = (data as { cancelled?: unknown } | null)?.cancelled === true;
  if (cancelled) pushAdminAlert();
  const again = await rpc("rider_my_account_deletion");
  return { ok: true, data: { ...mine(again.data), cancelled } };
}

/* ------------------------------------------------------------------------------------------------
 * Admin → Riders → Deletion requests
 * ---------------------------------------------------------------------------------------------- */

const uuid = z.string().uuid("That request is not valid. Reload the page.");
const PAGE = "/admin/riders";
/** Riders and requests only: never the shop's catalogue or settings cache (see `revalidateOps` in actions/admin.ts). */
const refreshRiders = () => revalidatePath(PAGE);

/** A fresh server-side check of the session, then `is_admin()`; the database functions check again. */
async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("SESSION_EXPIRED");
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) throw new Error("FORBIDDEN");
  return { supabase, rpc: supabase.rpc.bind(supabase) as unknown as Rpc };
}
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: friendlyError(e) });
const refused = (error: RpcError): { ok: false; error: string } => ({ ok: false, error: isMissing(error) ? NOT_ON_STAFF : friendlyError(error) });

/** A request the form could not match (a typo, an old number): staff say which rider it is about. */
export async function matchRiderDeletionAction(id: string, partnerId: string): Promise<ActionResult> {
  const parsed = z.object({ id: uuid, partnerId: z.string().uuid("Choose the rider this request is about.") }).safeParse({ id, partnerId });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  try {
    const { rpc } = await requireAdmin();
    const { error } = await rpc("admin_match_rider_deletion", { p_id: parsed.data.id, p_partner_id: parsed.data.partnerId });
    if (error) return refused(error);
    refreshRiders();
    return { ok: true, data: undefined };
  } catch (e) { return fail(e); }
}

const VERIFY_METHODS = ["call_registered_number", "in_person", "app_session"] as const satisfies readonly RiderDeletionVerifyMethod[];

/** Staff confirm the request really comes from the rider, and say how. Nothing is deleted by this. */
export async function verifyRiderDeletionAction(id: string, method: RiderDeletionVerifyMethod, note: string): Promise<ActionResult> {
  const parsed = z.object({ id: uuid, method: z.enum(VERIFY_METHODS, { message: "Choose how you confirmed it is the rider." }), note: z.string().trim().min(10, "Write how you confirmed it (at least 10 characters).").max(500) }).safeParse({ id, method, note });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  try {
    const { rpc } = await requireAdmin();
    const { error } = await rpc("admin_verify_rider_deletion", { p_id: parsed.data.id, p_method: parsed.data.method, p_note: parsed.data.note });
    if (error) return refused(error);
    refreshRiders();
    return { ok: true, data: undefined };
  } catch (e) { return fail(e); }
}

/** Verified → processing: the rider is set offline when nothing is in hand; the answer lists what still blocks the deletion. */
export async function startRiderDeletionAction(id: string): Promise<ActionResult<{ plan: RiderDeletionPlan | null }>> {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  try {
    const { rpc } = await requireAdmin();
    const { data, error } = await rpc("admin_start_rider_deletion", { p_id: parsed.data });
    if (error) return refused(error);
    refreshRiders();
    after(() => deliverRiderAlerts().catch(() => undefined));
    return { ok: true, data: { plan: ((data as { plan?: RiderDeletionPlan } | null)?.plan) ?? null } };
  } catch (e) { return fail(e); }
}

export async function rejectRiderDeletionAction(id: string, reason: string): Promise<ActionResult> {
  const parsed = z.object({ id: uuid, reason: z.string().trim().min(10, "Write why the request is rejected (at least 10 characters).").max(500) }).safeParse({ id, reason });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  try {
    const { rpc } = await requireAdmin();
    const { error } = await rpc("admin_reject_rider_deletion", { p_id: parsed.data.id, p_reason: parsed.data.reason });
    if (error) return refused(error);
    refreshRiders();
    return { ok: true, data: undefined };
  } catch (e) { return fail(e); }
}

export type RiderDeletionFilesResult = { removed: RiderDeletionFile[]; left: RiderDeletionFile[]; /** False when the result could not be written on the request (the files' real state is still what `removed` / `left` say). */ recorded: boolean };

const fileList = (v: unknown): RiderDeletionFile[] =>
  Array.isArray(v) ? v.flatMap((f) => (f && typeof f === "object" && typeof (f as RiderDeletionFile).bucket === "string" && typeof (f as RiderDeletionFile).path === "string" ? [{ bucket: (f as RiderDeletionFile).bucket, path: (f as RiderDeletionFile).path }] : [])) : [];
const sameFile = (a: RiderDeletionFile, b: RiderDeletionFile) => a.bucket === b.bucket && a.path === b.path;

type Storage = { from: (bucket: string) => { remove: (paths: string[]) => PromiseLike<{ data: { name: string }[] | null; error: unknown }> } };

/** Asks Storage to remove the files and returns the ones Storage says it removed (a file a policy protects is left out of the answer without an error). */
async function removeWith(storage: Storage, files: RiderDeletionFile[]): Promise<RiderDeletionFile[]> {
  const gone: RiderDeletionFile[] = [];
  for (const bucket of [...new Set(files.map((f) => f.bucket))]) {
    const paths = files.filter((f) => f.bucket === bucket).map((f) => f.path);
    try {
      const { data, error } = await storage.from(bucket).remove(paths);
      if (error || !Array.isArray(data)) continue;
      const names = new Set(data.map((o) => o.name));
      for (const p of paths) if (names.has(p)) gone.push({ bucket, path: p });
    } catch { /* this bucket's files stay on the "left" list */ }
  }
  return gone;
}

/**
 * Removes a deleted account's files from Storage: first with the admin's own session (0084 adds the policy
 * that lets an admin delete from `avatars`), then, for whatever is left, with the service-role client when
 * the server has one. A file neither could remove is reported as left, to be removed by hand in Supabase
 * Storage: nothing is called removed unless Storage said so.
 */
async function removeDeletionFiles(supabase: { storage: unknown }, rpc: Rpc, id: string, files: RiderDeletionFile[], alreadyRemoved: RiderDeletionFile[] = []): Promise<RiderDeletionFilesResult> {
  let removed = [...alreadyRemoved];
  let left = files.filter((f) => !removed.some((g) => sameFile(f, g)));
  if (left.length) {
    removed = removed.concat(await removeWith(supabase.storage as Storage, left));
    left = files.filter((f) => !removed.some((g) => sameFile(f, g)));
  }
  if (left.length) {
    const admin = createAdminClient();
    if (admin) {
      removed = removed.concat(await removeWith(admin.storage as unknown as Storage, left));
      left = files.filter((f) => !removed.some((g) => sameFile(f, g)));
    }
  }
  const { error } = await rpc("admin_record_rider_deletion_files", { p_id: id, p_removed: removed, p_left: left });
  return { removed, left, recorded: !error };
}

export type RiderDeletionDone = { already: boolean; summary: RiderDeletionSummary | null; files: RiderDeletionFilesResult };

/**
 * The deletion itself (`admin_execute_rider_deletion`): only for a verified request with nothing in the
 * way. The database erases the sign-in and the personal data in one transaction and keeps the delivery,
 * cash, earning and payout records; this then removes the account's files from Storage and reports which
 * ones are really gone.
 */
export async function executeRiderDeletionAction(id: string): Promise<ActionResult<RiderDeletionDone>> {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  try {
    const { supabase, rpc } = await requireAdmin();
    const { data, error } = await rpc("admin_execute_rider_deletion", { p_id: parsed.data });
    if (error) return refused(error);
    const d = (data ?? {}) as { already?: boolean; summary?: RiderDeletionSummary | null; files?: unknown };
    const summary = d.summary ?? null;
    const files = await removeDeletionFiles(supabase, rpc, parsed.data, fileList(d.files), d.already ? fileList(summary?.files?.removed) : []);
    refreshRiders();
    after(() => deliverRiderAlerts().catch(() => undefined));
    return { ok: true, data: { already: d.already === true, summary, files } };
  } catch (e) { return fail(e); }
}

/**
 * "Try again" for files a completed deletion could not remove (for example before the server had a working
 * service-role key). It reads the completed request and only touches Storage: it never runs a deletion.
 */
export async function retryRiderDeletionFilesAction(id: string): Promise<ActionResult<RiderDeletionFilesResult>> {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  try {
    const { supabase, rpc } = await requireAdmin();
    const { data, error } = await rpc("admin_rider_deletion_requests", { p_status: "completed" });
    if (error) return refused(error);
    const row = ((data as { requests?: { id: string; summary?: RiderDeletionSummary | null }[] } | null)?.requests ?? []).find((r) => r.id === parsed.data);
    if (!row) return { ok: false, error: "This request is not a completed deletion. Reload the page." };
    const files = await removeDeletionFiles(supabase, rpc, parsed.data, fileList(row.summary?.files?.to_remove), fileList(row.summary?.files?.removed));
    refreshRiders();
    return { ok: true, data: files };
  } catch (e) { return fail(e); }
}
