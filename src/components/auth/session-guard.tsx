"use client";
import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import { adoptIdentity, announceSession, onSessionAnnounced } from "@/lib/session-identity";

const LAST_RELOAD = "md-guard-reload";

/**
 * Keeps a staff screen (admin, rider app) from outliving the sign-in it was drawn for.
 *
 * The frame of these apps is drawn once by the server for `userId` and then stays on screen while pages
 * change inside it. The session cookie is shared with the shop and with every other tab, so signing out,
 * or signing in as someone else, anywhere in this browser leaves this tab showing the previous person's
 * name over requests that now run as someone else (or as nobody). Whenever the tab is used again — shown,
 * focused, restored by the Back button, or told by another tab — the id in the cookie is compared with the
 * id this frame was drawn for, and on a difference the page is loaded again: the server then decides, as
 * it does for any request (the right frame, the sign-in page, or "this account has no access").
 *
 * The id is read from the session the browser already holds; nothing is sent anywhere and no token is
 * logged. When it cannot be read (offline while a refresh is due) the screen is left as it is.
 */
export function SessionGuard({ userId }: { userId: string }) {
  React.useEffect(() => {
    // The frame was drawn for this account, so it is who this browser is signed in as: clear anything kept
    // for another account and let the other tabs know.
    const change = adoptIdentity({ id: userId, guest: false });
    if (change.kind !== "same") announceSession();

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
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      off();
      window.removeEventListener("focus", onFocus); window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);
  return null;
}
