import "server-only";
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** Guards /api/cron/* with `Authorization: Bearer ${CRON_SECRET}` (Vercel Cron sends this header automatically). */
export function requireCronSecret(req: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured; refusing to run scheduled jobs." }, { status: 503 });
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(token); const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}

const same = (token: string, secret: string) => {
  const a = Buffer.from(token); const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * For /api/cron/notifications, which the DATABASE calls every minute (`run_notification_cron` → pg_net):
 * accepts `Bearer ${CRON_SECRET}` as before, or `Bearer <settings.notifications_cron_secret>` — a random value
 * the database made for itself (26 Nov 2026), read here with the service role, so nobody has to copy a
 * secret from Vercel into the settings. The stored value must be at least 32 characters; an empty or short
 * one never matches. Compared in constant time.
 */
export async function requireCronOrDbSecret(req: NextRequest): Promise<NextResponse | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const env = process.env.CRON_SECRET ?? "";
  if (env && same(token, env)) return null;
  const admin = createAdminClient();
  if (admin) {
    const { data } = await admin.from("settings").select("value").eq("key", "notifications_cron_secret").maybeSingle();
    const stored = typeof data?.value === "string" ? data.value : "";
    if (stored.length >= 32 && same(token, stored)) return null;
  }
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
