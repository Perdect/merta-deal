"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/utils";
import { getRiderAssignments, getRiderStanding, getRiderStats, type AssignmentStatus } from "@/lib/data/rider";
import { deliverRiderAlerts } from "@/lib/notifications/rider-alerts";
import type { ActionResult } from "./cart";
import type { Enums, Json } from "@/types/database";
import { indianMobile, riderAlertSmsMissing } from "@/lib/sms/otp-sms";
import { deliverDeliveryCode, deliveryCodeSmsStatus } from "@/lib/notifications/delivery-code";
import type { DeliveryPartner, RiderAssignment, RiderDeliveryCodeState, RiderStats } from "@/types/app";

export type RiderFormResult = { ok: false; error: string; fieldErrors?: Record<string, string> } | { ok: true; message?: string };

const VEHICLE_TYPES = ["bicycle", "bike", "scooter", "auto", "van"] as const satisfies readonly Enums<"vehicle_type">[];

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));
const registrationSchema = z.object({
  vehicle_type: z.enum(VEHICLE_TYPES, { message: "Pick your vehicle" }),
  vehicle_number: optionalText(16),
  license_number: optionalText(32),
  aadhaar_last4: z.string().trim().regex(/^\d{4}$/, "Enter the last 4 digits of your Aadhaar"),
  emergency_contact: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
});
const profileSchema = z.object({
  vehicle_type: z.enum(VEHICLE_TYPES, { message: "Pick your vehicle" }),
  vehicle_number: optionalText(16),
  license_number: optionalText(32),
  aadhaar_last4: z.string().trim().regex(/^\d{4}$/, "Enter the last 4 digits of your Aadhaar").optional().or(z.literal("")),
  emergency_contact: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number").optional().or(z.literal("")),
});

function flatten(err: z.ZodError) {
  const out: Record<string, string> = {};
  for (const issue of err.issues) { const k = String(issue.path[0] ?? "form"); if (!out[k]) out[k] = issue.message; }
  return out;
}
const norm = (v: string | undefined) => (v ? v.replace(/\s+/g, "").toUpperCase() : null);

/** First-time registration for a signed-in user without a delivery_partners row (own-row insert; status stays 'pending'). */
export async function registerRiderAction(_prev: RiderFormResult | null, formData: FormData): Promise<RiderFormResult> {
  const parsed = registrationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Please check the form", fieldErrors: flatten(parsed.error) };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in to continue." };
  const d = parsed.data;
  const values = { vehicle_type: d.vehicle_type, vehicle_number: norm(d.vehicle_number), license_number: norm(d.license_number), aadhaar_last4: d.aadhaar_last4, emergency_contact: d.emergency_contact };
  const { data: existing } = await supabase.from("delivery_partners").select("id").eq("user_id", user.id).maybeSingle();
  if (!existing) {
    // The same person may already be a partner on their other sign-in, or have an application waiting:
    // then nothing is filed twice (0060; the insert trigger refuses it too).
    const standing = await getRiderStanding();
    if (standing?.otherAccount) return { ok: false, error: friendlyError({ message: "RIDER_ACCOUNT_EXISTS" }) };
    if (standing?.application === "new") return { ok: false, error: friendlyError({ message: "RIDER_APPLICATION_PENDING" }) };
  }
  if (existing) {
    // The sign-up trigger already created the row (role = rider): just complete it.
    const { error } = await supabase.from("delivery_partners").update(values).eq("id", existing.id);
    if (error) return { ok: false, error: friendlyError(error) };
  } else {
    const { data: city } = await supabase.from("cities").select("id").eq("slug", "merta-city").maybeSingle();
    const { error } = await supabase.from("delivery_partners").insert({ user_id: user.id, city_id: city?.id ?? null, ...values });
    if (error) return { ok: false, error: friendlyError(error) };
  }
  revalidatePath("/rider", "layout");
  return { ok: true, message: "Registration submitted. An admin will review and activate your account." };
}

/** Edit own vehicle / document details. `status`, ratings and totals are protected by a DB trigger. */
export async function updateRiderProfileAction(_prev: RiderFormResult | null, formData: FormData): Promise<RiderFormResult> {
  const parsed = profileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Please check the form", fieldErrors: flatten(parsed.error) };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in to continue." };
  const d = parsed.data;
  const patch: Partial<DeliveryPartner> = { vehicle_type: d.vehicle_type, vehicle_number: norm(d.vehicle_number), license_number: norm(d.license_number), emergency_contact: d.emergency_contact || null };
  if (d.aadhaar_last4) patch.aadhaar_last4 = d.aadhaar_last4;
  const { error } = await supabase.from("delivery_partners").update(patch).eq("user_id", user.id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/rider", "layout");
  return { ok: true, message: "Profile updated." };
}

/** Go online (requires a real GPS fix from the browser) or offline. */
export type SetOnlineResult = ActionResult<{ is_online: boolean }> | { ok: false; error: string; code: "ACTIVE_DELIVERIES" };
export async function setOnlineAction(online: boolean, coords?: { lat: number; lng: number }): Promise<SetOnlineResult> {
  if (online && (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng))) return { ok: false, error: "Location is required to go online. Allow GPS access and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rider_set_online", online ? { p_online: true, p_lat: coords!.lat, p_lng: coords!.lng } : { p_online: false });
  // 0078: the database refuses to set a rider offline while they hold a delivery.
  if (error && /ACTIVE_DELIVERIES/.test(error.message ?? "")) return { ok: false, error: friendlyError(error), code: "ACTIVE_DELIVERIES" };
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/rider");
  // Going online or offline re-offers waiting orders (dispatch_pending): the riders they went to are alerted once this answer is out.
  after(() => deliverRiderAlerts().catch(() => undefined));
  return { ok: true, data: { is_online: Boolean((data as { is_online?: boolean })?.is_online) } };
}

/**
 * "Go offline after current deliveries" (0078, `rider_set_offline_after`): no new requests from now, the
 * deliveries in hand go on, and the database sets the rider offline when the last one is over. `supported`
 * is false on a database without the function, so the screen can say the option is not there yet.
 */
export async function setOfflineAfterAction(on: boolean): Promise<ActionResult<{ supported: boolean; is_online: boolean; offline_after: boolean }>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rider_set_offline_after" as never, { p_on: on } as never);
  if (error && (error.code === "PGRST202" || error.code === "42883")) return { ok: true, data: { supported: false, is_online: true, offline_after: false } };
  if (error) return { ok: false, error: friendlyError(error) };
  const d = (data ?? {}) as { is_online?: boolean; offline_after?: boolean };
  // The offers this rider held were closed and their orders offered to others: those riders are alerted.
  after(() => deliverRiderAlerts().catch(() => undefined));
  return { ok: true, data: { supported: true, is_online: Boolean(d.is_online), offline_after: Boolean(d.offline_after) } };
}

export type RespondOutcome = "taken" | "expired" | "moved_on";
export type RespondResult = ActionResult<{ status: string; reassigned_to: string | null; already: boolean }> | { ok: false; error: string; outcome: RespondOutcome };

/**
 * Accept or decline an offer. The database decides: a repeat of an answer that already went through comes back
 * `already: true`, an offer another rider won is `outcome: "taken"`, one that ran out is `outcome: "expired"`
 * (the server records the expiry and re-offers), and an offer withdrawn or cancelled meanwhile is `"moved_on"`.
 * Nothing is reported as accepted until the server has said so.
 */
export async function respondAssignmentAction(assignmentId: string, accept: boolean): Promise<RespondResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rider_respond_assignment", { p_assignment_id: assignmentId, p_accept: accept });
  if (error) {
    if (/^INVALID_STATE/.test(error.message)) return { ok: false, error: "This request is no longer open. It was withdrawn, cancelled or already answered.", outcome: "moved_on" };
    return { ok: false, error: friendlyError(error) };
  }
  const res = data as { ok?: boolean; status?: string; error?: string; reassigned_to?: string | null; already?: boolean };
  revalidatePath("/rider");
  // An accept closes the other riders' requests and a decline offers the order to the next rider: their alerts
  // go out after this rider has the answer. Each one is re-checked in the database before it is sent.
  after(() => deliverRiderAlerts().catch(() => undefined));
  if (res.ok === false) {
    const code = res.error ?? "OFFER_EXPIRED";
    return { ok: false, error: friendlyError({ message: code }), outcome: code === "OFFER_TAKEN" ? "taken" : "expired" };
  }
  return { ok: true, data: { status: res.status ?? (accept ? "accepted" : "rejected"), reassigned_to: res.reassigned_to ?? null, already: Boolean(res.already) } };
}

/**
 * Sends the delivery OTP a request asked for and, when it did not go out and the server could not record that
 * itself (no usable service-role key or no approved template), records "not sent" with the rider's own session
 * (0077, `rider_delivery_otp_unsent`: assignee only, a request still waiting only). Without that record both
 * screens said "Sending OTP…" for a minute before admitting it. True when the SMS is known not to have gone.
 */
async function sendOrSettleDeliveryCode(supabase: Awaited<ReturnType<typeof createClient>>, assignmentId: string): Promise<{ outcome: "sent" | "failed" | "unavailable" | "held"; notSent: boolean }> {
  const out = await deliverDeliveryCode(assignmentId).catch(() => ({ status: "held", reason: "error" }) as const);
  if (out.status === "sent") return { outcome: "sent", notSent: false };
  // "held" is also the answer for a request already handled or being sent right now: the database tells them
  // apart and changes only one that is still waiting.
  const status = out.status === "failed" || deliveryCodeSmsStatus().configured ? "failed" : "unavailable";
  const { data } = await supabase.rpc("rider_delivery_otp_unsent" as never, { p_assignment_id: assignmentId, p_status: status } as never);
  const settled = (data as unknown as { ok?: boolean } | null)?.ok === true;
  const known = out.status === "failed" || out.status === "unavailable" || (out.status === "held" && ["service_role_missing", "claim_failed", "not_migrated", "error"].includes(out.reason));
  return { outcome: out.status, notSent: settled || known };
}

/**
 * Records "I am at the customer" on the assignment (idempotent). The app no longer reports reaching the pickup
 * point (three steps since 24 Dec 2026), so this only ever marks the customer's door. On a database that still
 * sends the delivery OTP on arrival (before 0077, or with its setting off) this is also when the OTP goes to the
 * customer: one request per assignment however often this is called, sent once this answer is out. What
 * happened to it is read back from the database (`rider_delivery_otp_state`), never assumed here.
 */
export async function riderArrivedAction(assignmentId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("rider_mark_arrived", { p_assignment_id: assignmentId, p_where: "customer" });
  if (error) return { ok: false, error: friendlyError(error) };
  // Only after the database accepted this rider as the assignee at the customer's door. With 0077 switched on
  // nothing is waiting here (the OTP is asked for by the Send OTP tap) and this does nothing.
  after(() => sendOrSettleDeliveryCode(supabase, assignmentId).then(() => undefined, () => undefined));
  return { ok: true, data: undefined };
}

export type DeliveryCodeResend = {
  /** False when the server has no approved delivery-code SMS template: the customer reads the code from their order screen. */
  sms_configured: boolean;
  /** `sent` only when the SMS panel accepted the message. */
  outcome: "sent" | "failed" | "unavailable" | "held";
  state: RiderDeliveryCodeState | null;
};
export type DeliveryCodeResendResult = ActionResult<DeliveryCodeResend> | { ok: false; error: string; code: string; retry_in_seconds?: number };

/**
 * The rider asks for a new delivery code SMS. The database decides whether that is allowed (assignee, at the
 * customer, cooldown, cap, not locked) and withdraws the earlier SMS code; the SMS is then sent and the SMS
 * panel's real answer comes back. Nothing here ever holds the code for the rider to see.
 */
export async function resendDeliveryCodeAction(assignmentId: string): Promise<DeliveryCodeResendResult> {
  if (!/^[0-9a-f-]{36}$/.test(assignmentId)) return { ok: false, error: "Invalid delivery" };
  const sms = deliveryCodeSmsStatus();
  // Without an approved template a resend could only add another "not sent" line: nothing new is asked for. A request
  // from the arrival that is still waiting is answered as not configured, so the rider's screen stops saying "sending".
  const supabase = await createClient();
  if (!sms.configured) {
    // Only for the rider on this delivery: the database answers this read for the assignee and nobody else.
    const { error: notMine } = await supabase.rpc("rider_delivery_otp_state" as never, { p_assignment_id: assignmentId } as never);
    if (notMine) return { ok: false, error: friendlyError(notMine) };
    await sendOrSettleDeliveryCode(supabase, assignmentId);
    return { ok: false, code: "OTP_SMS_UNAVAILABLE", error: friendlyError({ message: "OTP_SMS_UNAVAILABLE" }) };
  }
  const { data, error } = await supabase.rpc("rider_resend_delivery_otp" as never, { p_assignment_id: assignmentId } as never);
  if (error) return { ok: false, error: friendlyError(error) };
  const res = data as unknown as { ok: boolean; code?: string; retry_in_seconds?: number };
  if (!res.ok) return { ok: false, code: res.code ?? "OTP_RESEND_REFUSED", error: friendlyError({ message: res.code ?? "OTP_RESEND_REFUSED" }), retry_in_seconds: res.retry_in_seconds };
  const out = await sendOrSettleDeliveryCode(supabase, assignmentId);
  const { data: state } = await supabase.rpc("rider_delivery_otp_state" as never, { p_assignment_id: assignmentId } as never);
  return { ok: true, data: { sms_configured: true, outcome: out.outcome, state: (state as unknown as RiderDeliveryCodeState | null) ?? null } };
}

export type DeliveryCodeRequest = {
  /** False on a database without 0077: there the OTP was already asked for when the rider reached the customer. */
  supported: boolean;
  state: RiderDeliveryCodeState | null;
  /** True when this request already knows the SMS did not go out (not set up, refused, or it could not be claimed), so the phone need not wait to say so. */
  not_sent?: boolean;
};
export type DeliveryCodeRequestResult = ActionResult<DeliveryCodeRequest> | { ok: false; error: string; code: OtpFailCode | "INVALID_STATE" };

/**
 * The rider's "Complete order" tap (0077): the money is confirmed (cash on delivery) or held (online), so the
 * delivery OTP is asked for now, once per delivery, and sent to the customer. The database makes every check
 * (assignee, at the customer, payment, photo) and answers a refusal with the same codes the OTP check uses.
 * How the SMS really went is read back from the database, never assumed; the code never comes here.
 */
export async function requestDeliveryCodeAction(assignmentId: string, cashCollected = false, upiCollected = false): Promise<DeliveryCodeRequestResult> {
  if (!/^[0-9a-f-]{36}$/.test(assignmentId)) return { ok: false, error: "Invalid delivery" };
  const supabase = await createClient();
  const readState = async () => {
    const { data } = await supabase.rpc("rider_delivery_otp_state" as never, { p_assignment_id: assignmentId } as never);
    return (data as unknown as RiderDeliveryCodeState | null) ?? null;
  };
  const { data, error } = await supabase.rpc("rider_request_delivery_otp" as never, { p_assignment_id: assignmentId, p_cash_collected: cashCollected, p_upi_collected: upiCollected } as never);
  if (error) {
    // Before 0077 the OTP goes out when the rider reaches the customer: nothing more to ask for here.
    if (error.code === "PGRST202" || error.code === "42883") return { ok: true, data: { supported: false, state: await readState() } };
    return { ok: false, error: friendlyError(error) };
  }
  const res = data as unknown as { ok: boolean; code?: string; reason?: string };
  if (!res.ok) {
    const code = res.code === "INVALID_STATE" ? "INVALID_STATE" : (OTP_FAIL_CODES as readonly string[]).includes(res.code ?? "") ? (res.code as OtpFailCode) : "INVALID_STATE";
    return { ok: false, code, error: res.reason ?? friendlyError({ message: res.code ?? "INVALID_STATE" }) };
  }
  // Sent now, inside this request, so the answer the rider sees is the SMS panel's own. Calling it again for
  // a request already handled sends nothing (one claim per request).
  const { notSent } = await sendOrSettleDeliveryCode(supabase, assignmentId);
  return { ok: true, data: { supported: true, state: await readState(), ...(notSent ? { not_sent: true } : {}) } };
}

export async function pickupAction(assignmentId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("rider_pickup", { p_assignment_id: assignmentId });
  if (error) {
    if (error.message.startsWith("ORDER_NOT_READY")) return { ok: false, error: "This order is not packed yet. Please wait at the pickup point or call Merta Deal." };
    return { ok: false, error: friendlyError(error) };
  }
  revalidatePath("/rider");
  return { ok: true, data: undefined };
}

/**
 * Why a code was not accepted. 0059: OTP_INCORRECT | OTP_EXPIRED | OTP_NOT_ISSUED | OTP_LOCKED. 0063 adds
 * OTP_RATE_LIMITED (wait `retry_in_seconds`), PAYMENT_PENDING (online payment not confirmed) and
 * CASH_NOT_CONFIRMED (Cash on Delivery needs the rider's collection tick; no try is used).
 */
export type OtpFailCode = "OTP_INCORRECT" | "OTP_EXPIRED" | "OTP_NOT_ISSUED" | "OTP_LOCKED" | "OTP_RATE_LIMITED" | "PAYMENT_PENDING" | "CASH_NOT_CONFIRMED" | "PROOF_REQUIRED";
// PROOF_REQUIRED (0074): the photo of the delivered order is required and missing; no try is used.
const OTP_FAIL_CODES: readonly OtpFailCode[] = ["OTP_INCORRECT", "OTP_EXPIRED", "OTP_NOT_ISSUED", "OTP_LOCKED", "OTP_RATE_LIMITED", "PAYMENT_PENDING", "CASH_NOT_CONFIRMED", "PROOF_REQUIRED"];
export type OtpResult =
  | { ok: true; status: "delivered"; reward_points: number; already?: boolean }
  | { ok: false; reason: string; code?: OtpFailCode; attempts_left?: number; locked?: boolean; needs_cash?: boolean; new_code_needed?: boolean; retry_in_seconds?: number };

/**
 * Verifies the customer's delivery code (6 digits since 0063; a code made before it has 4) and, for Cash on
 * Delivery, the rider's confirmation that the full amount was collected. The database checks it: only the
 * assigned rider, only a picked-up delivery, only a live code made for this assignment. A wrong, expired or
 * locked code is a normal response (`data.ok === false` with a `code`), not an error, and leaves the order
 * undelivered. Safe to retry: a repeat after success returns `already: true`. The code is sent in the request body only.
 */
export async function verifyOtpAction(assignmentId: string, otp: string, cashCollected = false, upiCollected = false): Promise<ActionResult<OtpResult>> {
  const digits = otp.replace(/\D/g, "");
  if (digits.length !== 4 && digits.length !== 6) return { ok: false, error: "Enter the delivery OTP from the customer." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("verify_delivery_otp", { p_assignment_id: assignmentId, p_otp: digits, p_cash_collected: cashCollected, ...(upiCollected ? { p_upi_collected: true } : {}) } as never);
  if (error) return { ok: false, error: friendlyError(error) };
  const res = data as { ok: boolean; reason?: string; code?: string; attempts_left?: number; reward_points?: number; locked?: boolean; needs_cash?: boolean; already?: boolean; new_code_needed?: boolean; retry_in_seconds?: number };
  revalidatePath("/rider", "layout");
  if (res.ok) return { ok: true, data: { ok: true, status: "delivered", reward_points: Number(res.reward_points ?? 0), already: Boolean(res.already) } };
  const code = OTP_FAIL_CODES.find((c) => c === res.code);
  // friendlyError knows the 0059 codes; for a newer one it hands the code back, and the server's own reason is used.
  const mapped = code ? friendlyError({ message: code }) : null;
  return {
    ok: true,
    data: {
      ok: false, reason: mapped && mapped !== code ? mapped : res.reason ?? "Incorrect OTP", code,
      attempts_left: typeof res.attempts_left === "number" ? res.attempts_left : undefined,
      locked: Boolean(res.locked), needs_cash: Boolean(res.needs_cash), new_code_needed: Boolean(res.new_code_needed),
      retry_in_seconds: typeof res.retry_in_seconds === "number" ? res.retry_in_seconds : undefined,
    },
  };
}

export type RiderHomeData = { stats: RiderStats | null; offers: RiderAssignment[]; active: RiderAssignment[] };

/** One round-trip refresh for the rider home screen (called after realtime events). */
export async function refreshRiderHomeAction(): Promise<ActionResult<RiderHomeData>> {
  try {
    const [stats, offers, active] = await Promise.all([getRiderStats(), getRiderAssignments(["offered"]), getRiderAssignments(["accepted", "picked_up"])]);
    return { ok: true, data: { stats, offers, active } };
  } catch (err) {
    return { ok: false, error: friendlyError(err) };
  }
}

export async function refreshRiderStatsAction(): Promise<ActionResult<RiderStats | null>> {
  try {
    return { ok: true, data: await getRiderStats() };
  } catch (err) {
    return { ok: false, error: friendlyError(err) };
  }
}

export async function getRiderAssignmentsAction(statuses: AssignmentStatus[]): Promise<ActionResult<RiderAssignment[]>> {
  try {
    return { ok: true, data: await getRiderAssignments(statuses) };
  } catch (err) {
    return { ok: false, error: friendlyError(err) };
  }
}

export async function markRiderNotificationsReadAction(ids?: string[]): Promise<ActionResult<number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mark_notifications_read", { p_ids: ids });
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/rider/profile");
  return { ok: true, data: Number(data ?? 0) };
}

/** Saves the rider's app language on their profile (`preferences.language`), so Account → Settings shows the same choice. */
/**
 * The rider's own profile photo (shown in the app's top bar, to the customer on the tracking screen and to
 * staff on the Riders list). The picture is uploaded from the phone into the rider's own folder of the
 * public `avatars` bucket; this only records its address, and only an address inside that folder.
 */
export async function setRiderPhotoAction(url: string | null): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in to continue." };
  if (url !== null) {
    const base = `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "")}/storage/v1/object/public/avatars/${user.id}/`;
    if (typeof url !== "string" || url.length > 500 || !url.startsWith(base) || /[?#\s]|\.\./.test(url.slice(base.length))) return { ok: false, error: "That photo could not be saved. Please try again." };
  }
  const { error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", user.id);
  if (error) return { ok: false, error: friendlyError(error) };
  return { ok: true, data: undefined };
}

export async function setRiderLanguageAction(lang: "en" | "hi"): Promise<ActionResult> {
  if (lang !== "en" && lang !== "hi") return { ok: false, error: "Unknown language" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in to continue." };
  const { data: profile } = await supabase.from("profiles").select("preferences").eq("id", user.id).maybeSingle();
  const existing = (profile?.preferences && typeof profile.preferences === "object" && !Array.isArray(profile.preferences) ? profile.preferences : {}) as Record<string, unknown>;
  const { error } = await supabase.from("profiles").update({ preferences: { ...existing, language: lang } }).eq("id", user.id);
  if (error) return { ok: false, error: friendlyError(error) };
  return { ok: true, data: undefined };
}

/**
 * Rider's own choice: also get an SMS for each delivery request. Kept on their profile
 * (`preferences.rider_sms_alerts`, own row); the database reads it before every SMS (`rider_alert_claim`).
 * Switching it on needs a mobile number on the profile, and is refused while the server has no approved
 * SMS template, so the switch never promises a message that cannot be sent.
 */
export async function setRiderSmsAlertsAction(on: boolean): Promise<ActionResult<{ on: boolean }>> {
  if (typeof on !== "boolean") return { ok: false, error: "Invalid choice" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in to continue." };
  const { data: profile, error: readError } = await supabase.from("profiles").select("preferences, phone").eq("id", user.id).maybeSingle();
  if (readError) return { ok: false, error: friendlyError(readError) };
  if (on) {
    if (riderAlertSmsMissing().length > 0) return { ok: false, error: "SMS alerts are not set up yet." };
    if (!indianMobile(profile?.phone ?? "")) return { ok: false, error: "Add your mobile number to your profile first." };
  }
  const existing = (profile?.preferences && typeof profile.preferences === "object" && !Array.isArray(profile.preferences) ? profile.preferences : {}) as Record<string, unknown>;
  const { error } = await supabase.from("profiles").update({ preferences: { ...existing, rider_sms_alerts: on } as Json }).eq("id", user.id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/rider/profile");
  return { ok: true, data: { on } };
}

export type FailedDeliveryReason = "customer_unreachable" | "address_problem" | "customer_refused" | "vehicle_breakdown" | "emergency" | "other";
export type FailedDeliveryReport = { order_status: string;
  /** This report had already gone through (a retry after a lost answer); nothing was done twice. */ already?: boolean;
  /** The order was not collected yet: it went back to waiting for a rider, and the customer was told nothing. */ released?: boolean };
/**
 * The rider can't complete a delivery: the order goes back for re-dispatch and admin re-dispatches or cancels it.
 * `moved_on` is the database saying the delivery is not this rider's to report any more (cancelled, reassigned or
 * finished meanwhile): the screen closes the sheet and re-reads instead of leaving a dead delivery open. The two
 * newer reasons (vehicle breakdown, emergency) are refused as INVALID_REASON by a database without that migration.
 */
export async function reportFailedDeliveryAction(assignmentId: string, reason: FailedDeliveryReason, note?: string): Promise<ActionResult<FailedDeliveryReport> | { ok: false; error: string; moved_on: true }> {
  if (!/^[0-9a-f-]{36}$/.test(assignmentId)) return { ok: false, error: "Invalid delivery" };
  if (reason === "other" && (note ?? "").trim().length < 5) return { ok: false, error: "Describe what happened (at least 5 characters)." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rider_report_failed_delivery" as never, { p_assignment_id: assignmentId, p_reason: reason, p_note: note?.trim() || null } as never);
  if (error) return /^INVALID_STATE/.test(error.message ?? "") ? { ok: false, error: friendlyError(error), moved_on: true } : { ok: false, error: friendlyError(error) };
  revalidatePath("/rider");
  // The order is offered to other riders again: their alerts go out once this answer is out.
  after(() => deliverRiderAlerts().catch(() => undefined));
  const res = (data ?? {}) as { order_status?: unknown; already?: unknown; released?: unknown };
  return { ok: true, data: { order_status: String(res.order_status ?? ""), ...(res.already === true ? { already: true } : {}), ...(res.released === true ? { released: true } : {}) } };
}

export type BeforeSignOut = {
  /** False on a database without `rider_before_sign_out`: nothing was recorded and nobody was told. */ supported: boolean;
  /** Deliveries this rider still holds (accepted or collected). They stay assigned; staff are told. */ active: number;
  /** True when the rider was set offline and their open requests were closed (only with no delivery in hand). */ went_offline: boolean;
};
/**
 * Called before every rider sign-out. With no delivery in hand the database sets the rider offline and closes
 * their open requests, so no order waits on a phone that is signed out. With a delivery in hand it changes
 * nothing about it, records the sign-out and tells the admins. The sign-out itself is `endSessionAction`.
 */
export async function riderBeforeSignOutAction(): Promise<ActionResult<BeforeSignOut>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rider_before_sign_out" as never);
  if (error && (error.code === "PGRST202" || error.code === "42883")) return { ok: true, data: { supported: false, active: 0, went_offline: false } };
  if (error) return { ok: false, error: friendlyError(error) };
  const d = (data ?? {}) as { active?: unknown; went_offline?: unknown };
  // Closed requests are offered to other riders: they are alerted once this answer is out.
  if (d.went_offline === true) after(() => deliverRiderAlerts().catch(() => undefined));
  return { ok: true, data: { supported: true, active: Number(d.active ?? 0) || 0, went_offline: d.went_offline === true } };
}

/* ---------- Public application (0047): no account needed; an admin creates the email sign-in after review ---------- */
export type RiderApplicationInput = { fullName: string; phone: string; email: string; vehicle_type: string; vehicle_number?: string; license_number?: string; aadhaar_last4?: string; emergency_contact?: string; note?: string };
const applicationSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your name").max(80),
  phone: z.string().transform((v) => v.replace(/\D/g, "").slice(-10)).pipe(z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number")),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  vehicle_type: z.enum(["bicycle", "bike", "scooter", "auto", "van"]),
  vehicle_number: z.string().trim().max(15).optional().or(z.literal("")),
  license_number: z.string().trim().max(30).optional().or(z.literal("")),
  aadhaar_last4: z.string().trim().regex(/^(\d{4})?$/, "Enter the last 4 digits of your Aadhaar").optional().or(z.literal("")),
  emergency_contact: z.string().transform((v) => v.replace(/\D/g, "")).pipe(z.string().regex(/^([6-9]\d{9})?$/, "Enter a 10-digit mobile number")).optional().or(z.literal("")),
  note: z.string().trim().max(500).optional().or(z.literal("")),
});
export async function submitRiderApplicationAction(input: RiderApplicationInput): Promise<ActionResult<{ id: string }> & { fieldErrors?: Record<string, string> }> {
  const parsed = applicationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please check the form", fieldErrors: flatten(parsed.error) };
  const d = parsed.data;
  const supabase = await createClient();
  type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await (supabase.rpc.bind(supabase) as unknown as Rpc)("submit_rider_application", {
    p_full_name: d.fullName, p_phone: d.phone, p_email: d.email, p_vehicle_type: d.vehicle_type,
    p_vehicle_number: d.vehicle_number || null, p_license_number: d.license_number || null, p_aadhaar_last4: d.aadhaar_last4 || null,
    p_emergency_contact: d.emergency_contact || null, p_note: d.note || null,
  });
  if (error) return { ok: false, error: friendlyError(error) };
  return { ok: true, data: data as { id: string } };
}
