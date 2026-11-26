"use client";
import { create } from "zustand";
import type { Address, CartSummary, Coupon } from "@/types/app";
import type { SessionUser } from "@/lib/supabase/server";
import { announceSession } from "@/lib/session-identity";

/** What `/api/me` returns: everything in the shop chrome that depends on who is signed in. */
export type Me = {
  user: SessionUser | null;
  isGuest: boolean;
  name: string | null;
  phone: string | null;
  walletBalance: number;
  addresses: Address[];
  unread: number;
  /** Live coupons; `blocked` says why this customer cannot use one (first order only, already used, …). */
  coupons: (Coupon & { blocked?: string | null })[];
  cart: CartSummary | null;
};

export { SESSION_EVENT } from "@/lib/session-identity";

/**
 * The signed-in customer's chrome data, loaded after the page is on screen so the catalogue pages
 * themselves carry nothing personal and can be served from the CDN. `me` is null until the first
 * answer; components treat that as "visitor" (the server actions behind every button check again).
 *
 * `ended` is set when an account that was signed in here is no longer, without anyone having signed out
 * in this browser (the session was ended elsewhere, or its cookies were cleared). The customer is told
 * once and offered the sign-in again before anything carries on as a guest.
 */
type MeState = { me: Me | null; loading: boolean; ended: boolean; setMe: (me: Me) => void; setLoading: (v: boolean) => void; setEnded: (v: boolean) => void };

export const useMeStore = create<MeState>((set) => ({
  me: null,
  loading: false,
  ended: false,
  // An answer with someone in it ends the "signed out" state; one without leaves it as it is.
  setMe: (me) => set((s) => ({ me, loading: false, ended: me.user && !me.isGuest ? false : s.ended })),
  setLoading: (loading) => set({ loading }),
  setEnded: (ended) => set({ ended }),
}));

export const useSignedIn = () => useMeStore((s) => Boolean(s.me?.user));
export const useAddresses = () => useMeStore((s) => s.me?.addresses ?? EMPTY_ADDRESSES);
const EMPTY_ADDRESSES: Address[] = [];

/**
 * Tell the provider the session or its data changed (sign-in, guest session started, address saved).
 * Other tabs of the site hear it too and reload their own copy.
 */
export function notifySessionChanged() {
  announceSession();
}

/**
 * For a button that would start a guest session: when an account's sign-in has just ended here, say so
 * and offer the sign-in instead, once. Returns true when it did (the caller stops); after that the
 * customer may carry on as a guest if that is what they want.
 */
export function signInEnded(): boolean {
  const s = useMeStore.getState();
  if (!s.ended) return false;
  s.setEnded(false);
  return true;
}
