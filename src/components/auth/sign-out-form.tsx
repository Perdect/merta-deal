"use client";
import * as React from "react";
import { endSessionAction, type StaffPortal } from "@/lib/actions/auth";
import { forgetIdentity } from "@/lib/session-identity";
import { toast } from "@/components/ui/toast";

/**
 * The one sign-out form: the shop's "Log Out", the admin's menu item and the rider profile's row all put
 * their own button inside it (a submit button; `useFormStatus` works as before).
 *
 * In order: the server ends this browser's session, everything personal this browser was keeping is
 * cleared (`forgetIdentity`: cart copy, checkout choices, a saved-address delivery location, and other
 * open tabs are told), and the page is REPLACED rather than softly redirected. A full load is the point:
 * nothing drawn or held in memory for the account that just left is still there for whoever uses this
 * browser next.
 */
export function SignOutForm({ portal, className, children }: { portal?: StaffPortal; className?: string; children: React.ReactNode }) {
  const action = async () => {
    let to: string;
    try {
      to = (await endSessionAction(portal ?? null)).redirectTo;
    } catch {
      toast.error("Couldn't sign out", "Check your internet connection and try again.");
      return;
    }
    forgetIdentity();
    window.location.replace(to);
    // Keep the button busy until the new page takes over.
    await new Promise(() => {});
  };
  return <form action={action} className={className}>{children}</form>;
}
