"use client";
import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import { onSessionAnnounced } from "@/lib/session-identity";

const LAST_RELOAD = "md-guard-reload";

/**
 * Keeps a staff screen (admin, rider app) from outliving the sign-in it was drawn for.
 *
 * The frame of these apps is drawn once by the server for `userId` and then stays on screen while pages
 * change inside it. The staff session cookie is shared by every admin and rider tab, so signing out,
 * or signing in as someone else, anywhere in this browser leaves this tab showing the previous person's
 * name over requests that now run as someone else (or as nobody). Since 26 Nov 2026 the staff apps keep
 * their own sign-in (`realm.ts`), so the shop's sign-ins no longer touch it and what the shop keeps in this
 * browser is not this frame's to clear. Whenever the tab is used again — shown,
 * focused, restored by the Back button, or told by another tab — and whenever the browser's own Supabase
 * client reports that the sign-in ended or now belongs to someone else (a refresh token that was refused, a
 * sign-out it heard of, while the tab simply stayed open), the id in the cookie is compared with the
 * id this frame was drawn for, and on a difference the page is loaded again: the server then decides, as
 * it does for any request (the right frame, the sign-in page, or "this account has no access").
 *
 * The id is read from the session the browser already holds; nothing is sent anywhere and no token is
 * logged. When it cannot be read (offline while a refresh is due) the screen is left as it is.
 */
export function SessionGuard({ userId }: { userId: string }) {
  React.useEffect(() => {
    let checking = false;
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        const { data, error } = await createClient().auth.getSession();
        if (error) return;
        if ((data.session?.user?.id ?? null) === userId) return;
        // Never more than one reload every few seconds, whatever happens.
        const last = Number(window.sessionStorage.getItem(LAST_RELOAD) ?? 0);
        if (Date.now() - last < 8000) return;
        window.sessionStorage.setItem(LAST_RELOAD, String(Date.now()));
        window.location.reload();
      } catch { /* storage or network unavailable: leave the screen as it is */ } finally { checking = false; }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    const onFocus = () => { void check(); };
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) void check(); };
    const off = onSessionAnnounced(onFocus);
    // The project's own browser client for this realm. The check is put off to the next task: the library
    // holds its session lock while it calls back, and `getSession()` inside the callback would wait on it.
    let later: ReturnType<typeof setTimeout> | null = null;
    const { data: auth } = createClient().auth.onAuthStateChange((event, session) => {
      // Not the report made on subscribing (the frame was drawn from that same cookie a moment ago): only changes after it.
      if (event === "INITIAL_SESSION" || (event !== "SIGNED_OUT" && (session?.user?.id ?? null) === userId)) return;
      if (later) clearTimeout(later);
      later = setTimeout(() => { later = null; void check(); }, 0);
    });
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      off(); auth.subscription.unsubscribe(); if (later) clearTimeout(later);
      window.removeEventListener("focus", onFocus); window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);
  return null;
}
