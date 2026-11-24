"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useMeStore, type Me } from "@/stores/me-store";
import { useCartStore } from "@/stores/cart-store";
import { CART_CHANNEL } from "@/lib/cart-sync";
import { adoptIdentity, onSessionAnnounced, SESSION_EVENT } from "@/lib/session-identity";
import { toast } from "@/components/ui/toast";

/**
 * Loads the personal part of the shop chrome (`/api/me`) once the page is on screen and keeps it
 * fresh: again when the tab is focused, shown or restored from the back/forward cache, when the network
 * returns, when another tab changes the cart or the session (BroadcastChannel) and when sign-in, a new
 * guest session or an address save says so (`notifySessionChanged`). The pages themselves carry nothing
 * personal, so they come from the CDN.
 *
 * Every answer is for the account in the session cookie at that moment. When that is a different account
 * from the one this tab was showing, or nobody, the previous person's things are cleared
 * (`adoptIdentity`) and the server-drawn parts of the page are fetched again, so a name, an address or an
 * "Admin console" link never outlives the sign-in it belonged to. An answer that only says "could not
 * check" (503) changes nothing.
 */
export function MeProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const setMe = useMeStore((s) => s.setMe);
  const setLoading = useMeStore((s) => s.setLoading);
  const setEnded = useMeStore((s) => s.setEnded);
  const setSummary = useCartStore((s) => s.setSummary);

  React.useEffect(() => {
    let alive = true; let latest = 0; let busy = false;
    const apply = (me: Me) => {
      const change = adoptIdentity(me.user ? { id: me.user.id, guest: me.isGuest } : null);
      setMe(me); setSummary(me.cart);
      if (change.kind === "ended") {
        setEnded(true);
        toast.custom({ tone: "info", title: "You've been signed out", description: "Sign in again to see your orders and saved addresses.", action: { label: "Sign in", onClick: () => useCartStore.getState().openSheet("login") } });
      }
      if (change.redraw) router.refresh();
    };
    /**
     * `fresh`: the session is known to have changed, so a request already on its way may carry the old
     * account's answer. It is overtaken: only the newest request's answer is ever applied.
     */
    const load = (fresh = false) => {
      if (busy && !fresh) return;
      const mine = ++latest; busy = true;
      setLoading(true);
      fetch("/api/me", { credentials: "same-origin", cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<Me>) : Promise.reject(new Error(String(r.status)))))
        .then((me) => { if (alive && mine === latest) apply(me); })
        .catch(() => { if (alive && mine === latest) setLoading(false); })
        .finally(() => { if (mine === latest) busy = false; });
    };
    const t = setTimeout(() => load(), 0);
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    const onEvent = () => load();
    const onSession = () => load(true);
    // A page brought back by the Back button is the old page exactly as it was left, whoever is signed in now.
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) load(true); };
    const cart = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CART_CHANNEL) : null;
    if (cart) cart.onmessage = onEvent;
    const offSession = onSessionAnnounced(onSession);
    window.addEventListener("focus", onEvent);
    window.addEventListener("online", onEvent);
    window.addEventListener("pageshow", onShow);
    window.addEventListener(SESSION_EVENT, onSession);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false; clearTimeout(t); cart?.close(); offSession();
      window.removeEventListener("focus", onEvent); window.removeEventListener("online", onEvent);
      window.removeEventListener("pageshow", onShow); window.removeEventListener(SESSION_EVENT, onSession);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, setMe, setLoading, setEnded, setSummary]);

  return <>{children}</>;
}
