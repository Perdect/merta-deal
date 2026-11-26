"use client";
import * as React from "react";
import { BadgeCheck, Bike, Clock3, LogIn } from "lucide-react";
import type { RiderStanding } from "@/lib/data/rider";
import { SignOutForm } from "@/components/auth/sign-out-form";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/ui/misc";
import { RiderRegistration } from "./rider-registration";

const SIGN_IN = "/rider/login?denied=1&next=%2Frider";
const PARTNER_STATE: Record<NonNullable<RiderStanding["otherAccount"]>, string> = {
  active: "It is approved and ready for deliveries.",
  pending: "It is waiting for Merta Deal to approve it.",
  suspended: "It is paused at the moment; Merta Deal can tell you why.",
};

/**
 * What the rider app shows to a signed-in account that has no delivery partner record of its own.
 *
 * That is not the same as "a new applicant". The usual reason is that the person is signed in with their
 * shopping account (mobile + OTP) while their delivery partner account is the email + password one an
 * admin created: the same browser holds one sign-in for the shop and the rider app. They used to land
 * straight on the application form and were asked for their vehicle and documents all over again.
 *
 * So the form is never the first thing shown:
 *  - the mobile number this sign-in proved by OTP already has a partner account → say so and send them to
 *    the delivery partner sign-in; no form at all;
 *  - that number has an application waiting for review → say it was received; no form;
 *  - otherwise (or when the standing could not be read) → ask which it is: sign in to an existing partner
 *    account, or apply. Only "apply" opens the form.
 * Nothing here approves, links or changes any account.
 */
export function RiderGate({ name, standing }: { name: string | null; standing: RiderStanding | null }) {
  const [applying, setApplying] = React.useState(false);
  if (applying) return <RiderRegistration name={name} />;

  const existing = standing?.otherAccount ?? null;
  const received = !existing && standing?.application === "new";
  return (
    <div className="flex min-h-dvh flex-col bg-surface-2">
      <header className="px-4 pb-2 pt-3" style={{ paddingTop: "calc(var(--safe-top) + 12px)" }}>
        <div className="flex h-14 items-center gap-2.5 rounded-[20px] bg-card px-3.5 shadow-card">
          <LogoMark size={30} /><span className="font-display text-base font-extrabold text-ink">Merta<span className="text-fresh">Deal</span> <span className="text-ink-3">Delivery partner</span></span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-lg flex-1 px-4 py-4 safe-bottom">
        <div className="rounded-[24px] bg-card p-5 shadow-card">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            {existing ? <BadgeCheck className="h-6 w-6" aria-hidden /> : received ? <Clock3 className="h-6 w-6" aria-hidden /> : <Bike className="h-6 w-6" aria-hidden />}
          </span>
          {existing ? (
            <>
              <h1 className="mt-4 font-display text-xl font-extrabold text-ink">You already have a delivery partner account</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">Your mobile number is on a delivery partner account. {PARTNER_STATE[existing]}</p>
              <p className="mt-2 text-sm leading-relaxed text-ink-3">Right now you are signed in with your shopping account, which is a separate sign-in. There is nothing to fill in again: sign in with the delivery partner email and password Merta Deal gave you.</p>
              <Button href={SIGN_IN} size="lg" fullWidth className="mt-5 h-14 rounded-2xl text-[16px]"><LogIn className="h-5 w-5" aria-hidden /> Sign in as delivery partner</Button>
              <p className="mt-3 text-center text-xs text-ink-3">Forgot the password? Use &ldquo;Forgot password&rdquo; on the next screen.</p>
            </>
          ) : received ? (
            <>
              <h1 className="mt-4 font-display text-xl font-extrabold text-ink">We have your application</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">Your details are with Merta Deal and waiting for review. There is nothing more to fill in.</p>
              <p className="mt-2 text-sm leading-relaxed text-ink-3">Once it is approved you get a delivery partner email and password. Sign in with those here to start delivering.</p>
              <Button href={SIGN_IN} size="lg" variant="outline" fullWidth className="mt-5 h-14 rounded-2xl text-[16px]"><LogIn className="h-5 w-5" aria-hidden /> I have my delivery partner sign-in</Button>
            </>
          ) : (
            <>
              <h1 className="mt-4 font-display text-xl font-extrabold text-ink">Delivery partner app</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{name ? `${name}, you` : "You"} are signed in with a shopping account. It is not a delivery partner account.</p>
              <p className="mt-2 text-sm leading-relaxed text-ink-3">If Merta Deal has already approved you, sign in with the delivery partner email and password you were given. Your record and deliveries are on that account; you do not need to apply again.</p>
              <Button href={SIGN_IN} size="lg" fullWidth className="mt-5 h-14 rounded-2xl text-[16px]"><LogIn className="h-5 w-5" aria-hidden /> Sign in as delivery partner</Button>
              <Button type="button" size="lg" variant="outline" fullWidth className="mt-3 h-14 rounded-2xl text-[16px]" onClick={() => setApplying(true)}>I am new: apply to deliver</Button>
            </>
          )}
        </div>
        <SignOutForm portal="rider" className="mt-6 text-center">
          <Button type="submit" variant="link" className="text-ink-3">Sign out</Button>
        </SignOutForm>
      </main>
    </div>
  );
}
