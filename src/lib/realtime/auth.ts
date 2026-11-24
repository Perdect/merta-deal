import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

/**
 * Makes Realtime wait for the sign-in before a channel joins.
 *
 * Why this exists (found 24 Nov 2026, supabase-js / realtime-js 2.116.0): `channel.subscribe()` writes the
 * join message at once, with whatever token the socket holds at that moment, and queues it until the
 * socket opens. The socket only learns the token from an async read of the session, so a channel that is
 * subscribed in the same tick the client is created (every effect on a freshly loaded page) joins WITHOUT
 * a token. The server then treats it as the public (anon) key. The library asks for the token again after
 * the join, but only sends it to the channel when its value has changed, and by then it has not. So the
 * channel reports SUBSCRIBED, row-level security hides every order and delivery row from "anon", and
 * nothing arrives until the token is next renewed (up to an hour later) or the page is reloaded and the
 * server draws the new rows itself. Production showed exactly that: the admin frame's `orders` and
 * `notifications` subscriptions of a freshly loaded page were held with role `anon`.
 *
 * The fix is the one Supabase documents for authorised channels (`await realtime.setAuth()` before
 * subscribing), applied to every channel this client makes so no caller can forget it: `subscribe()` is
 * held back until the socket has the token, then runs unchanged. A channel removed while it waits is
 * never joined. Signed-out visitors resolve to the public key, which is what they should join with.
 *
 * It also re-reads the token when the tab comes back or the network returns, so channels that rejoin
 * after a sleep do it with a current token instead of being refused once with the expired one.
 *
 * Nothing here widens what anyone can see: the token is the signed-in person's own, and the database's
 * row-level security decides what each role receives.
 *
 * No path aliases and no browser globals at module level, so a Node harness can load it against a fake socket.
 */
type Realtime = SupabaseClient["realtime"];
type Guardable = { realtime: Realtime; channel: SupabaseClient["channel"] };

/** One read of the session should take a few milliseconds (it is a cookie); a refresh in flight can take longer. */
const TOKEN_READ_TIMEOUT_MS = 6_000;
const RETRY_MAX_MS = 5_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function withTimeout(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    work.then(() => undefined, () => undefined).then(() => { clearTimeout(timer); resolve(); });
  });
}

const guarded = new WeakSet<object>();

export function guardRealtimeAuth<C extends Guardable>(client: C): C {
  if (guarded.has(client)) return client;
  guarded.add(client);
  const realtime = client.realtime;

  /** Channels whose `subscribe()` is being held until the token is known. */
  const waiting = new Set<RealtimeChannel>();
  const anyStillWanted = () => {
    const open = realtime.getChannels();
    for (const ch of waiting) { if (open.includes(ch)) return true; waiting.delete(ch); }
    return false;
  };

  let reading: Promise<void> | null = null;
  /**
   * Resolves when the socket holds a token. Shared by every waiting channel: overlapping `setAuth()` calls
   * cancel one another inside the library (only the newest applies), so each caller asking on its own
   * could return before any of them had set the value.
   */
  const tokenKnown = (): Promise<void> => {
    if (realtime.accessTokenValue) return Promise.resolve();
    reading ??= (async () => {
      for (let attempt = 0; !realtime.accessTokenValue && anyStillWanted(); attempt++) {
        await withTimeout(realtime.setAuth(), TOKEN_READ_TIMEOUT_MS);
        if (!realtime.accessTokenValue) await sleep(Math.min(100 * 2 ** attempt, RETRY_MAX_MS));
      }
    })().finally(() => { reading = null; });
    return reading;
  };

  const makeChannel = client.channel.bind(client);
  client.channel = ((...args: Parameters<SupabaseClient["channel"]>) => {
    const ch = makeChannel(...args);
    if (guarded.has(ch)) return ch; // the same topic returns the same channel object
    guarded.add(ch);
    const subscribe = ch.subscribe.bind(ch);
    ch.subscribe = ((callback, timeout) => {
      if (realtime.accessTokenValue) return subscribe(callback, timeout);
      waiting.add(ch);
      void tokenKnown().then(() => {
        // Removed while it waited (an unmount, or React's development double-mount): never join it.
        if (waiting.delete(ch) && realtime.getChannels().includes(ch)) subscribe(callback, timeout);
      });
      return ch;
    }) as RealtimeChannel["subscribe"];
    return ch;
  }) as C["channel"];

  if (typeof window !== "undefined" && typeof document !== "undefined") {
    // The heartbeat re-reads the token every 25 s, but a tab that slept has no heartbeat until its socket is
    // back, and the channels rejoin with the token they last had. Read it now, before they do.
    const reread = () => { if (realtime.getChannels().length) void realtime.setAuth().catch(() => undefined); };
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reread(); });
    window.addEventListener("online", reread);
    window.addEventListener("pageshow", (e) => { if (e.persisted) reread(); });
  }
  return client;
}
