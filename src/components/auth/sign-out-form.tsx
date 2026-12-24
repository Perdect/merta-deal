"use client";
import * as React from "react";
import { endSessionAction, type StaffPortal } from "@/lib/actions/auth";
import { forgetIdentity } from "@/lib/session-identity";
import { toast } from "@/components/ui/toast";

/**
 * The one sign-out form: the shop's "Log Out", the admin's menu item and the rider profile's row all put
 * their own button inside it (a submit button; `useFormStatus` works as before).
 *
 * In order: the server ends this browser's session for this app (the shop and the staff apps keep separate
 * sign-ins, see `src/lib/supabase/realm.ts`), everything personal this browser was keeping is
 * cleared (`forgetIdentity`: cart copy, checkout choices, a saved-address delivery location, and other
 * open tabs are told), and the page is REPLACED rather than softly redirected. A full load is the point:
 * nothing drawn or held in memory for the account that just left is still there for whoever uses this
 * browser next.
 *
 * `before` (the rider app only) runs first: it tells the server the rider is signing out and may stop to ask
 * (a delivery still in hand). When it resolves false the person stays signed in and nothing else happens.
 * Without it the form behaves exactly as described above.
 */
export function SignOutForm({ portal, className, children, before }: { portal?: StaffPortal; className?: string; children: React.ReactNode; before?: () => Promise<boolean> }) {
  const action = async () => {
    let to: string;
    try {
      if (before && !(await before())) return;
      to = (await endSessionAction(portal ?? null)).redirectTo;
    } catch {
      toast.error("Couldn't sign out", "Check your internet connection and try again.");
      return;
    }
    // What this browser keeps for the shop belongs to the shop's sign-in; a staff sign-out leaves it alone.
    if (!portal) forgetIdentity();
    window.location.replace(to);
    // Keep the button busy until the new page takes over.
    await new Promise(() => {});
  };
  return <form action={action} className={className}>{children}</form>;
}
