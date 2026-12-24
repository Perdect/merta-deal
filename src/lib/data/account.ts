import { cache } from "react";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import type { Address, Coupon, Notification, Profile } from "@/types/app";
import type { MyServiceRequest } from "@/lib/service-requests";

export const getMyProfile = cache(async (): Promise<Profile | null> => {
  const [supabase, user] = await Promise.all([createClient(), getAuthUser()]);
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  return (data as Profile) ?? null;
});

export const getMyAddresses = cache(async (): Promise<Address[]> => {
  const [supabase, user] = await Promise.all([createClient(), getAuthUser()]);
  if (!user) return [];
  const { data } = await supabase.from("addresses").select("*").eq("user_id", user.id).order("is_default", { ascending: false }).order("created_at");
  return (data ?? []) as Address[];
});

export const getMyNotifications = cache(async (limit = 50): Promise<{ items: Notification[]; unread: number }> => {
  const [supabase, user] = await Promise.all([createClient(), getAuthUser()]);
  if (!user) return { items: [], unread: 0 };
  const [{ data }, { count }] = await Promise.all([
    supabase.from("notifications").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(limit),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("is_read", false),
  ]);
  return { items: (data ?? []) as Notification[], unread: count ?? 0 };
});

/** A live coupon, and why this customer cannot use it right now (null = they can, cart permitting). */
export type AvailableCoupon = Coupon & { blocked: string | null };

/**
 * The live coupons, each with the reason it is not for this customer, worked out with the same account
 * rules `validate_coupon` applies (first order only, per-person limit, overall limit, start date), so
 * the cart can show it as locked instead of offering an Apply that the server will refuse. Rules that
 * depend on the cart (minimum amount, category) are left to the cart and to the server. Expired coupons
 * are left out. Eligible coupons come first.
 */
export const getAvailableCoupons = cache(async (): Promise<AvailableCoupon[]> => {
  const [supabase, user] = await Promise.all([createClient(), getAuthUser()]);
  const { data } = await supabase.from("coupons").select("*").eq("is_active", true).order("created_at", { ascending: false });
  const now = Date.now();
  const live = ((data ?? []) as Coupon[]).filter((c) => !c.expires_at || new Date(c.expires_at).getTime() >= now);
  let orders = 0; const used = new Map<string, number>();
  if (user && !user.is_anonymous && live.length) {
    const [o, u] = await Promise.all([
      supabase.from("orders").select("id", { count: "exact", head: true }).eq("user_id", user.id).not("status", "in", "(cancelled,rejected)"),
      supabase.from("coupon_usage").select("coupon_id").eq("user_id", user.id),
    ]);
    orders = o.count ?? 0;
    for (const r of u.data ?? []) used.set(r.coupon_id, (used.get(r.coupon_id) ?? 0) + 1);
  }
  const blockedFor = (c: Coupon): string | null => {
    if (c.starts_at && new Date(c.starts_at).getTime() > now) return "Starts soon";
    if (c.usage_limit != null && c.used_count >= c.usage_limit) return "All claimed";
    if ((used.get(c.id) ?? 0) >= c.per_user_limit) return "You have already used this coupon";
    if (c.first_order_only && orders > 0) return "Only for your first order";
    return null;
  };
  return live.map((c) => ({ ...c, blocked: blockedFor(c) })).sort((a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)));
});

export const getWallet = cache(async () => {
  const [supabase, user] = await Promise.all([createClient(), getAuthUser()]);
  if (!user) return { balance: 0, transactions: [] };
  const { data: profile } = await supabase.from("profiles").select("wallet_balance").eq("id", user.id).maybeSingle();
  const { data: txns } = await supabase.from("wallet_transactions").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(50);
  return { balance: Number(profile?.wallet_balance ?? 0), transactions: txns ?? [] };
});

export const getRewards = cache(async () => {
  const [supabase, user] = await Promise.all([createClient(), getAuthUser()]);
  const emptyReferralStats = { pending: 0, rewarded: 0, creditsAvailable: 0 };
  if (!user) return { points: 0, transactions: [], referralStats: emptyReferralStats };
  const { data: profile } = await supabase.from("profiles").select("reward_points, referral_code").eq("id", user.id).maybeSingle();
  const [{ data: txns }, { data: statsData }] = await Promise.all([
    supabase.from("reward_transactions").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(50),
    supabase.rpc("my_referral_stats" as never),
  ]);
  const s = statsData as unknown as { pending?: number; rewarded?: number; credits_available?: number } | null;
  const referralStats = s ? { pending: Number(s.pending ?? 0), rewarded: Number(s.rewarded ?? 0), creditsAvailable: Number(s.credits_available ?? 0) } : emptyReferralStats;
  return { points: Number(profile?.reward_points ?? 0), referralCode: profile?.referral_code ?? null, transactions: txns ?? [], referralStats };
});

export const getMyTickets = cache(async () => {
  const [supabase, user] = await Promise.all([createClient(), getAuthUser()]);
  if (!user) return [];
  const { data } = await supabase.from("support_tickets").select("*").eq("user_id", user.id).order("created_at", { ascending: false });
  return data ?? [];
});

export const getTicket = cache(async (id: string) => {
  const supabase = await createClient();
  const { data: ticket } = await supabase.from("support_tickets").select("*").eq("id", id).maybeSingle();
  if (!ticket) return null;
  const { data: messages } = await supabase.from("support_messages").select("*").eq("ticket_id", id).order("created_at");
  return { ticket, messages: messages ?? [] };
});

/**
 * The signed-in customer's own service requests (0081, `my_service_requests`): `on` with the list,
 * `not_migrated` while the function is not in the database yet (the screen then says the list is not switched
 * on, never "no requests"), `error` when the read failed.
 */
export type MyServiceRequestsRead = { state: "on"; requests: MyServiceRequest[] } | { state: "not_migrated" } | { state: "error" };
export const getMyServiceRequests = cache(async (): Promise<MyServiceRequestsRead> => {
  const supabase = await createClient();
  try {
    // The generated types do not know this function until `pnpm gen:types` is run after the migration.
    const { data, error } = await (supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: { message: string } | null }>)("my_service_requests");
    if (error) return /could not find the function|PGRST202|function .* does not exist|schema cache/i.test(error.message) ? { state: "not_migrated" } : { state: "error" };
    const list = (data as { requests?: unknown } | null)?.requests;
    return Array.isArray(list) ? { state: "on", requests: list as MyServiceRequest[] } : { state: "error" };
  } catch { return { state: "error" }; }
});
