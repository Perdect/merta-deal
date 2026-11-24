import type { RealtimeChannel } from "@supabase/supabase-js";

/** `live` = changes are really being delivered · `offline` = errored, timed out, closed or refused · else `connecting`. */
export type LiveState = "connecting" | "live" | "offline";

/**
 * After a channel joins, the server attaches its Postgres subscription a few seconds later and says so
 * with a `system` message. If that message never comes (an older server), the channel is taken as live
 * after this long rather than left "connecting" for ever.
 */
const CONFIRM_FALLBACK_MS = 15_000;
/** A first confirmation slower than this leaves a gap worth one refetch (a cold Realtime tenant takes 6–15 s). */
const SLOW_START_MS = 8_000;

type SystemMessage = { extension?: string; status?: string; message?: string } | null | undefined;

/** Why a catch-up fetch is being asked for: changes came back after being down, or the first start was slow. */
export type CatchUpReason = "recovered" | "slow-start";

/**
 * Subscribes a channel that listens to `postgres_changes` and reports what is true about it.
 *
 * `SUBSCRIBED` alone only means the channel joined. Changes start flowing when the server has attached
 * the Postgres subscription, which it announces with a `system` message (`postgres_changes` / `ok`), and
 * they stop silently if it reports `error` (it retries by itself). So:
 *  - `onState("live")` only after that confirmation; `"offline"` on a channel error, a timeout, a close or
 *    a refused subscription. Callers poll while the state is not `live`.
 *  - `onCatchUp(why)` whenever changes start flowing again after they were not (`"recovered"`: a reconnect,
 *    a refused subscription that came back) and after a slow first start (`"slow-start"`): whatever happened
 *    in between was not delivered, so the caller fetches once. A normal quick start does not call it.
 *
 * Add the `postgres_changes` handlers before calling this (handlers cannot be added after `subscribe()`).
 * Returns a stop function for the caller's cleanup; the caller still removes the channel.
 */
export function subscribeLive(channel: RealtimeChannel, { onState, onCatchUp, onJoin }: {
  onState?: (state: LiveState) => void; onCatchUp?: (why: CatchUpReason) => void;
  /** The channel itself has (re)joined; changes follow once the state turns `live`. */
  onJoin?: () => void;
}): () => void {
  const startedAt = Date.now();
  let state: LiveState = "connecting";
  let stopped = false;
  let wasDown = false;
  let confirmed = false;
  let fallback: ReturnType<typeof setTimeout> | null = null;
  const clearFallback = () => { if (fallback) { clearTimeout(fallback); fallback = null; } };

  const set = (next: LiveState) => {
    if (stopped) return;
    if (next !== "live") { if (next === "offline") wasDown = true; if (next !== state) { state = next; onState?.(next); } return; }
    const slowStart = !confirmed && Date.now() - startedAt > SLOW_START_MS;
    const why: CatchUpReason | null = wasDown ? "recovered" : slowStart ? "slow-start" : null;
    confirmed = true; wasDown = false;
    if (state !== "live") { state = "live"; onState?.("live"); }
    if (why) onCatchUp?.(why);
  };

  channel.on("system", {}, (payload: SystemMessage) => {
    if (payload?.extension !== "postgres_changes") return;
    clearFallback();
    set(payload.status === "ok" ? "live" : "offline");
  });
  channel.subscribe((status) => {
    clearFallback();
    if (status === "SUBSCRIBED") {
      // Joined; not live until the server confirms the Postgres subscription (or the fallback runs out).
      set("connecting");
      if (!stopped) onJoin?.();
      fallback = setTimeout(() => { fallback = null; set("live"); }, CONFIRM_FALLBACK_MS);
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") set("offline");
  });

  return () => { stopped = true; clearFallback(); };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * A row filter on a uuid column must carry a real uuid: the Realtime server refuses the whole subscription
 * otherwise and then retries it every few seconds for as long as the page is open (the development
 * previews' made-up ids did this against the live project, 493 times in a day).
 */
export function isUuid(value: unknown): value is string { return typeof value === "string" && UUID.test(value); }
