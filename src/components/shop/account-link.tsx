"use client";
import * as React from "react";
import Link from "next/link";
import { User } from "lucide-react";
import { useMeStore } from "@/stores/me-store";
import dynamic from "next/dynamic";

/* The sign-in popup (and the Supabase client it uses) loads only when "Profile" is tapped: it was ~70 KB of
   compressed JavaScript on every shop page for a popup most visitors never open. */
const LoginModal = dynamic(() => import("@/components/auth/login-modal").then((m) => m.LoginModal), { ssr: false });

/**
 * Desktop account button. Signed in: the first name (unread dot) and a link to the account. Signed out or
 * only a guest session: "Profile", which opens the login popup in place (no account pages, no "Guest").
 */
export function AccountLink({ eta = "minutes" }: { eta?: string }) {
  const me = useMeStore((s) => s.me);
  const [open, setOpen] = React.useState(false);
  const account = me?.user && !me.isGuest ? me.user : null;
  const unread = account ? me?.unread ?? 0 : 0;
  const cls = "flex h-10 items-center gap-2 rounded-full px-2.5 text-ink-2 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-600";
  if (!account) {
    return (
      <>
        <button type="button" onClick={() => setOpen(true)} className={cls}><User className="h-5 w-5" strokeWidth={1.75} aria-hidden /><span className="text-sm font-semibold">Profile</span></button>
        {open ? <LoginModal open={open} onClose={() => setOpen(false)} eta={eta} title="Login to your account" /> : null}
      </>
    );
  }
  return (
    <Link href="/account" aria-label={unread > 0 ? `Account, ${unread} unread notifications` : "Account"} className={cls}>
      <User className="h-5 w-5" strokeWidth={1.75} aria-hidden /><span className="text-sm font-semibold">{account.fullName?.split(" ")[0] || "Account"}</span>
      {unread > 0 ? <span aria-hidden className="h-2 w-2 rounded-full bg-saffron-500" /> : null}
    </Link>
  );
}
