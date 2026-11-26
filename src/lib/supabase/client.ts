"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { env } from "@/lib/env";
import { guardRealtimeAuth } from "@/lib/realtime/auth";
import { realmCookieOptions, realmForPath, type Realm } from "@/lib/supabase/realm";

type BrowserClient = ReturnType<typeof createBrowserClient<Database>>;
const clients: Partial<Record<Realm, BrowserClient>> = {};

/**
 * Browser Supabase client, one per sign-in realm (see `realm.ts`): the shop and the staff apps (admin,
 * rider app) keep separate sessions in the same browser, so the client is chosen by the page's own address
 * each time it is asked for. Uses the anon key; RLS enforces access.
 *
 * Its Realtime channels wait for the signed-in person's token before they join (`guardRealtimeAuth`):
 * without that, a channel subscribed while a page loads joins as the public key, says SUBSCRIBED and
 * receives none of the rows row-level security protects. Always make channels through this client.
 */
export function createClient() {
  const realm = typeof window === "undefined" ? "shop" : realmForPath(window.location.pathname);
  const existing = clients[realm];
  if (existing) return existing;
  // `isSingleton: false`: the library's own singleton would hand the shop's client to the admin and back.
  const client = createBrowserClient<Database>(env.supabaseUrl, env.supabaseAnonKey, { isSingleton: false, cookieOptions: realmCookieOptions(realm, env.supabaseUrl) });
  guardRealtimeAuth(client);
  clients[realm] = client;
  return client;
}
