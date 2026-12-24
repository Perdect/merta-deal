"use client";
import * as React from "react";
import { Loader2 } from "lucide-react";

/**
 * Shown by the admin and rider layouts when the sign-in or the account's access could not be checked just
 * now (the database or the sign-in service did not answer): `getStaffAccess()` said `unsure`. It is not a
 * sign-out, so there is no login form here: the page loads itself again after a few seconds, a little
 * slower each time, and offers a button for someone who does not want to wait. The login link is only for
 * the case where it really does not come back.
 */
const KEY = "md-checking-signin";
const readTries = () => { try { return Number(window.sessionStorage.getItem(KEY) ?? 0) || 0; } catch { return 0; } };
const noSubscription = () => () => {};

export function CheckingSignIn({ portal }: { portal: "admin" | "rider" }) {
  // How many times this tab has already waited (kept for the tab only): read once, 0 on the server.
  const [first] = React.useState<{ n: number | null }>({ n: null });
  const tries = React.useSyncExternalStore(noSubscription, () => (first.n ??= readTries()), () => 0);
  React.useEffect(() => {
    const n = readTries();
    try { window.sessionStorage.setItem(KEY, String(n + 1)); } catch { /* private mode: fixed delay */ }
    const t = window.setTimeout(() => window.location.reload(), Math.min(4000 + n * 3000, 20000));
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface px-6 text-center">
      <div className="max-w-xs">
        <Loader2 className="mx-auto h-7 w-7 animate-spin text-ink-3" aria-hidden />
        <h1 className="mt-4 font-display text-lg font-bold text-ink">Checking your sign-in</h1>
        <p className="mt-1.5 text-sm text-ink-2">The connection is slow right now. You are still signed in; this screen tries again by itself.</p>
        <button type="button" onClick={() => window.location.reload()} className="tap mt-5 inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white">Try again now</button>
        {tries >= 4 ? <a href={`/${portal}/login`} className="mt-4 inline-block text-xs font-semibold text-ink-3 underline underline-offset-2">Still stuck? Open the sign-in page</a> : null}
      </div>
    </div>
  );
}

/** Clears the retry counter once a staff frame has rendered, so the next slow moment starts from a short wait. */
export function SignInChecked() {
  React.useEffect(() => { try { window.sessionStorage.removeItem(KEY); } catch { /* ignore */ } }, []);
  return null;
}
