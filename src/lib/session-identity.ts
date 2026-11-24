"use client";
import { useCartStore } from "@/stores/cart-store";
import { useCheckoutStore } from "@/stores/checkout-store";
import { useLocationStore } from "@/stores/location-store";
import { clearWholesaleDraft } from "@/lib/wholesale";

/**
 * Whose data this browser is holding.
 *
 * One browser has one session cookie, shared by the shop, the admin and the rider app, and every tab of
 * each. The server always answers for that cookie, but a tab also keeps things of its own: the cart and
 * the chosen address in memory, the delivery location and the checkout choices in localStorage, and the
 * frame the server drew for whoever was signed in when the tab opened. When the signed-in person changes
 * (a sign-out, another account signing in here or in another tab, a session that ended) those would
 * otherwise go on showing the previous person. This module is the one place that notices the change and
 * decides what happens to them.
 *
 * Two memories:
 *  - `md-identity` in localStorage: who the stored things belong to, for the whole browser.
 *  - `tab`: who this tab last drew, so a tab that slept through a change catches up when it is next used.
 *
 * Only the account id and whether it is a guest are kept; never a name, a phone number or a token.
 */
export type Identity = { id: string; guest: boolean } | null;

export type IdentityChange = {
  /**
   * same: nothing changed · first: nobody was recorded before · upgraded: a guest signed in and their cart
   * and addresses were carried over · switched: a different account · ended: an account's sign-in stopped
   * without anyone signing out here · left: a guest session was lost.
   */
  kind: "same" | "first" | "upgraded" | "switched" | "ended" | "left";
  /** This tab was drawn for someone else: the server-rendered parts must be fetched again. */
  redraw: boolean;
};

const KEY = "md-identity";
export const SESSION_CHANNEL = "md-session";
export const SESSION_EVENT = "md:session";

let tab: Identity | undefined;

function recorded(): Identity {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { id?: unknown; guest?: unknown };
    return typeof v.id === "string" && v.id ? { id: v.id, guest: v.guest === true } : null;
  } catch { return null; } // private mode, or something else wrote the key
}
function record(next: Identity) {
  try { if (next) window.localStorage.setItem(KEY, JSON.stringify({ id: next.id, guest: next.guest })); else window.localStorage.removeItem(KEY); } catch { /* private mode */ }
}
const idOf = (v: Identity | undefined) => v?.id ?? null;
/** A guest who signs in keeps what they chose: `merge_guest_cart` hands the same rows to the account. */
const carriedOver = (from: Identity | undefined, to: Identity) => Boolean(from?.guest && to && !to.guest);

/**
 * Everything personal this browser keeps outside the session cookie. The cart itself lives in the
 * database; what goes here is the copy on screen, the address and notes chosen for checkout, a delivery
 * location that is one of the account's saved addresses (a GPS fix or a typed pincode belongs to the
 * device, not to an account, and stays) and an unsent wholesale draft.
 */
export function wipePersonalState() {
  useCartStore.setState({ summary: null, pending: {}, draft: {}, notice: null, added: null, drawer: null, sheet: null });
  useCheckoutStore.setState({ addressId: null, deliveryType: "standard", slotKey: null, instructions: "", giftMessage: "", resume: null, added: [] });
  if (isSavedAddress(useLocationStore.getState().location) || isSavedAddress(storedLocation())) useLocationStore.getState().setLocation(null);
  clearWholesaleDraft();
}

type KeptLocation = { addressId?: string; source?: string } | null | undefined;
const isSavedAddress = (l: KeptLocation) => Boolean(l && (l.addressId || l.source === "address"));
/**
 * The delivery location as storage has it. This tab's own copy is not enough to go by: another tab may
 * have chosen an address after this one loaded, and it is storage that the next person's page reads.
 */
function storedLocation(): KeptLocation {
  try { return (JSON.parse(window.localStorage.getItem("md-location") ?? "null") as { state?: { location?: KeptLocation } } | null)?.state?.location ?? null; } catch { return null; }
}

/** Another tab already cleared or replaced the stored things: take them from storage instead of keeping this tab's old copy. */
function catchUp() {
  useCartStore.setState({ summary: null, pending: {}, draft: {}, notice: null, added: null, drawer: null, sheet: null });
  // Read storage BEFORE touching the stores: any `setState` writes this tab's whole (old) copy back over
  // what the other tab has just cleared.
  void Promise.resolve(useCheckoutStore.persist.rehydrate()).then(() => useCheckoutStore.setState({ added: [] }));
  void useLocationStore.persist.rehydrate();
}

/**
 * Tell this module who the server says is signed in (from `/api/me`, or from a frame the server has just
 * drawn for a known user). It clears what belonged to anyone else and reports what changed.
 */
export function adoptIdentity(next: Identity): IdentityChange {
  if (typeof window === "undefined") return { kind: "same", redraw: false };
  const known = recorded();
  const before = tab;
  tab = next;

  let kind: IdentityChange["kind"] = "same";
  if (idOf(known) !== idOf(next)) {
    if (!known) kind = "first";
    else if (!next) kind = known.guest ? "left" : "ended";
    else kind = carriedOver(known, next) ? "upgraded" : "switched";
    if (kind === "switched" || kind === "ended" || kind === "left") wipePersonalState();
    record(next);
  } else if (known && next && known.guest !== next.guest) record(next);

  const redraw = before !== undefined && idOf(before) !== idOf(next);
  // The record already matched, so another tab dealt with the change; this tab still holds the old copy.
  if (redraw && kind === "same" && !carriedOver(before, next)) catchUp();
  return { kind, redraw };
}

/**
 * Called when someone signs out here: forget who was signed in and clear what was theirs, so the next
 * person to use this browser starts clean and no "your sign-in ended" notice follows a deliberate sign-out.
 */
export function forgetIdentity() {
  if (typeof window === "undefined") return;
  wipePersonalState();
  record(null);
  tab = null;
  announceSession();
}

/** Names this tab on the channel, so its own announcement (already delivered as a window event) is not acted on twice. */
const TAB = Math.random().toString(36).slice(2);

/** Tell this tab's listeners and every other tab of the site that the session changed. */
export function announceSession() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SESSION_EVENT));
  try { const c = new BroadcastChannel(SESSION_CHANNEL); c.postMessage(TAB); c.close(); } catch { /* not supported: tabs catch up when they are next focused */ }
}

/** Run `fn` when another tab says the session changed. Returns the unsubscribe. */
export function onSessionAnnounced(fn: () => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const c = new BroadcastChannel(SESSION_CHANNEL);
  c.onmessage = (e) => { if (e.data !== TAB) fn(); };
  return () => c.close();
}
