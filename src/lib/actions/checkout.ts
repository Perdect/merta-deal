"use server";
import { formatINR } from "@/lib/utils";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { deliverOrderAlerts } from "@/lib/notifications/order-alerts";
import { z } from "zod";
import { getPublicSettings } from "@/lib/data/catalog";
import { createClient, getAuthState } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { friendlyError } from "@/lib/utils";
import type { ActionResult } from "./cart";
import type { Address, DeliveryType, PaymentMethod } from "@/types/app";

const addressSchema = z.object({
  id: z.string().uuid().optional(),
  type: z.enum(["home", "work", "other"]).default("home"),
  label: z.string().max(40).optional().nullable(),
  full_name: z.string().trim().min(2, "Enter the receiver's name"),
  phone: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
  house: z.string().trim().min(1, "Enter your house, flat or shop number"),
  // Optional: most Merta addresses are house + area + landmark. Stored as "" (column is NOT NULL).
  street: z.string().trim().max(120).optional().nullable().transform((v) => v ?? ""),
  // Optional when the address carries a map pin (the rider navigates to the pin); stored as "" (column is NOT NULL).
  area: z.string().trim().max(80).optional().nullable().transform((v) => v ?? ""),
  landmark: z.string().trim().max(120).optional().nullable().transform((v) => v || null),
  city: z.string().min(2).default("Merta City"),
  pincode: z.string().regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit pincode"),
  lat: z.coerce.number().optional().nullable(),
  lng: z.coerce.number().optional().nullable(),
  is_default: z.coerce.boolean().default(false),
}).superRefine((a, ctx) => {
  // House number alone does not find a door: without a pin the rider needs the area or colony.
  if (a.area.length < 2 && (a.lat == null || a.lng == null)) ctx.addIssue({ code: "custom", path: ["area"], message: "Enter your area or colony, or choose the spot on the map" });
});
export type AddressInput = z.input<typeof addressSchema>;

/**
 * Saves an address for the signed-in (or newly started guest) user. The delivery zone is decided here,
 * by `service_status` (by the pin when there is one, otherwise by pincode): an address outside every area is refused with
 * `outsideArea`, never stored, so no client-side check can let one through. The zone lookup and the
 * "is there a default yet" count run in parallel; one round trip each instead of a chain.
 */
export async function saveAddressAction(input: AddressInput): Promise<ActionResult<Address> & { fieldErrors?: Record<string, string>; outsideArea?: boolean }> {
  const parsed = addressSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { ok: false, error: "Please fix the highlighted fields", fieldErrors };
  }
  const supabase = await createClient();
  const state = await getAuthState();
  let user: { id: string } | null = state.user;
  if (!user) {
    // Not "nobody is signed in" but "could not check": starting a guest session here would write over a
    // good sign-in and file the address under a new guest, so nothing is saved and the customer tries again.
    if (!state.certain) return { ok: false, error: "Couldn't confirm your sign-in just now. Check your connection and try again." };
    // First thing a new visitor does may be picking an address: start the guest session here, as ADD does.
    if (!env.anonymousAuthEnabled) return { ok: false, error: "Please sign in to save an address" };
    const { data: anon, error: anonErr } = await supabase.auth.signInAnonymously({ options: { data: { full_name: "Guest", role: "customer" } } });
    if (anonErr || !anon.user) return { ok: false, error: anonErr ? friendlyError(anonErr) : "Please sign in to save an address" };
    user = anon.user;
  }
  const { id, ...rest } = parsed.data;
  const hasPin = rest.lat != null && rest.lng != null;
  // A pin, when there is one, decides on its own (0083 makes the database hold the same rule); without a pin
  // the pincode decides, unless the shop asks for a pin on every address.
  const place = hasPin ? { p_lat: rest.lat as number, p_lng: rest.lng as number } : { p_pincode: rest.pincode };
  const statusRpc = supabase.rpc.bind(supabase) as unknown as (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const [status, defaults] = await Promise.all([
    statusRpc("service_status", place),
    // No checkbox in the form: the first saved address becomes the default; later ones only when chosen under Saved addresses.
    !rest.is_default && !id ? supabase.from("addresses").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("is_default", true) : Promise.resolve({ count: null as number | null }),
  ]);
  let zoneId: string | null = null;
  let reason: "outside" | "pin_required" = "outside";
  if (status.error) {
    // A database without 0083 has no service_status: ask find_zone, as before.
    const { data: zone } = await supabase.rpc("find_zone", place);
    zoneId = (zone as unknown as { id: string | null } | null)?.id ?? null;
  } else {
    const s = status.data as { status?: string; zone_id?: string | null } | null;
    // An area that is paused is still a delivery area: the address is saved, and the cart says delivery is paused.
    if (s?.status === "ok" || s?.status === "paused") zoneId = s.zone_id ?? null;
    else if (s?.status === "pin_required") reason = "pin_required";
  }
  const zoneRow = { id: zoneId };
  if (!zoneRow.id) {
    const brand = String((await getPublicSettings()).brand_name ?? "Merta Deal");
    return { ok: false, outsideArea: true, error: reason === "pin_required"
      ? "Choose the exact spot on the map for this address, so we can check that we deliver there."
      : hasPin
        ? `The pin is outside ${brand}'s delivery area. Move the pin to the delivery address.`
        : `Sorry, ${brand} doesn't deliver to this pincode yet.` };
  }
  const payload = { ...rest, user_id: user.id, zone_id: zoneRow.id, lat: rest.lat ?? null, lng: rest.lng ?? null, landmark: rest.landmark ?? null, label: rest.label ?? null };
  if (!payload.is_default && !id && !defaults.count) payload.is_default = true;
  if (payload.is_default) await supabase.from("addresses").update({ is_default: false }).eq("user_id", user.id);
  const q = id ? supabase.from("addresses").update(payload).eq("id", id).eq("user_id", user.id).select().single() : supabase.from("addresses").insert(payload).select().single();
  const { data, error } = await q;
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/checkout"); revalidatePath("/account/addresses");
  return { ok: true, data: data as Address };
}

export async function deleteAddressAction(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("addresses").delete().eq("id", id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/account/addresses");
  return { ok: true, data: undefined };
}

export async function setDefaultAddressAction(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in" };
  await supabase.from("addresses").update({ is_default: false }).eq("user_id", user.id);
  const { error } = await supabase.from("addresses").update({ is_default: true }).eq("id", id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/checkout"); revalidatePath("/account/addresses");
  return { ok: true, data: undefined };
}

export type PlaceOrderInput = { addressId: string; paymentMethod: PaymentMethod; deliveryType: DeliveryType; instructions?: string; scheduledStart?: string; scheduledEnd?: string; /** The "To pay" the customer confirmed: the order is refused if the bill has changed since (coupon expired, price or fee changed). */ expectedTotal?: number };
export type PlaceOrderResult = { order_id: string; order_number: string; total: number; payment_required: boolean; payment_method: PaymentMethod; /** cod | wallet | razorpay | upi (direct, confirmed by the admin) */ payment_provider?: string; upi_pending?: boolean };

export async function placeOrderAction(input: PlaceOrderInput): Promise<ActionResult<PlaceOrderResult>> {
  const supabase = await createClient();
  // The bill the customer confirmed must be the bill charged. place_order works the total out again from the
  // live cart, so a coupon that ran out, a price or a fee that changed while the payment sheet was open would
  // otherwise go through at a different amount. Checked against the same calculation just before placing.
  if (typeof input.expectedTotal === "number" && Number.isFinite(input.expectedTotal)) {
    const { data: now } = await supabase.rpc("cart_summary", { p_address_id: input.addressId, p_delivery_type: input.deliveryType });
    const total = Number((now as { total?: number } | null)?.total);
    if (Number.isFinite(total) && Math.abs(total - input.expectedTotal) > 0.009) {
      return { ok: false, error: `Your bill changed to ${formatINR(total, { precise: true })} (a price, fee or coupon changed). Check it and place the order again.` };
    }
  }
  const { data, error } = await supabase.rpc("place_order", {
    p_address_id: input.addressId,
    p_payment_method: input.paymentMethod,
    p_delivery_type: input.deliveryType,
    p_instructions: input.instructions || undefined,
    p_scheduled_start: input.scheduledStart || undefined,
    p_scheduled_end: input.scheduledEnd || undefined,
  });
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/cart"); revalidatePath("/orders");
  const placed = data as unknown as PlaceOrderResult;
  // The admin alert rows were written inside place_order's transaction; push / WhatsApp / email go out after
  // the customer has their answer. A failure here is recorded per channel and retried by the scheduler.
  after(() => deliverOrderAlerts({ orderId: placed.order_id }).catch(() => undefined));
  return { ok: true, data: placed };
}
