"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { env } from "@/lib/env";
import { guardRealtimeAuth } from "@/lib/realtime/auth";

let client: ReturnType<typeof createBrowserClient<Database>> | null = null;

/**
 * Browser Supabase client (singleton). Uses the anon key; RLS enforces access.
 *
 * Its Realtime channels wait for the signed-in person's token before they join (`guardRealtimeAuth`):
 * without that, a channel subscribed while a page loads joins as the public key, says SUBSCRIBED and
 * receives none of the rows row-level security protects. Always make channels through this client.
 */
export function createClient() {
  if (client) return client;
  client = createBrowserClient<Database>(env.supabaseUrl, env.supabaseAnonKey);
  guardRealtimeAuth(client);
  return client;
}
