"use client";
import { notifySessionChanged } from "@/stores/me-store";
import * as React from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { X, Pencil } from "lucide-react";
import { sendPhoneOtpAction, verifyPhoneOtpAction } from "@/lib/actions/auth";
import { env } from "@/lib/env";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/states";
import { InstallButtons } from "@/components/pwa/install-buttons";
import { useHydrated } from "@/hooks/use-hydrated";
import { useDialog } from "@/components/ui/overlay";
import { LoginArt } from "./login-art";
import { OtpInput } from "./otp-input";

/**
 * Sign-in over the current page: mobile number → the 6-digit code sent to it, and nothing else. A number
 * seen for the first time gets its account when the code is checked, so there is no sign-up, no PIN and no
 * guest button. One compact card (a bottom sheet on phones): the headline names the delivery time from the
 * settings, then the number, Continue, the terms and the app links; no logo. From md up the photo fills a panel beside it. Used from the cart panel so nobody loses their place: a guest session's id is sent along
 * and the server carries its cart and addresses over to the account (merge_guest_cart). Errors are the
 * server's own and stay on the card.
 */
export function LoginModal({ open, onClose, onVerified, eta, title = "Login to start ordering", defaultMobile, previewStep }: { open: boolean; onClose: () => void; /** Called instead of `onClose` once the code is accepted, for hosts that carry on with what the customer was doing. */ onVerified?: () => void; eta: string; /** Heading, e.g. "Login to place your order" from the cart. */ title?: string; /** Mobile number already given with the delivery address: pre-filled so it is not typed twice. Pass it as `key` too so a new address refreshes it. */ defaultMobile?: string | null; /** Development preview only: open on the code step without sending anything. */ previewStep?: "otp" }) {
  const hydrated = useHydrated();
  const router = useRouter();
  const [mobile, setMobile] = React.useState(() => { const d = (defaultMobile ?? "").replace(/\D/g, "").slice(-10); return /^[6-9]\d{9}$/.test(d) ? d : ""; });
  const [step, setStep] = React.useState<"mobile" | "otp">(previewStep ?? "mobile");
  const [otp, setOtp] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [cooldown, setCooldown] = React.useState(previewStep ? 24 : 0);
  const [guestId, setGuestId] = React.useState("");
  React.useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const sendOtp = async () => {
    if (mobile.length !== 10 || busy) return;
    setBusy(true); setError(null);
    const r = await sendPhoneOtpAction(mobile);
    setBusy(false);
    if (r.ok) { setOtp(""); setStep("otp"); setCooldown(30); } else setError(r.error);
  };
  const verifyOtp = async (code = otp) => {
    if (code.length !== 6 || busy) return;
    setBusy(true); setError(null);
    const r = await verifyPhoneOtpAction(mobile, code, guestId || undefined);
    if (!r.ok) { setBusy(false); setOtp(""); setError(r.error); return; }
    // Signed in: the chrome reloads its personal data and the page re-renders for the account; the sheet closes with it.
    notifySessionChanged();
    router.refresh();
    (onVerified ?? onClose)();
    setBusy(false);
  };

  // The guest session's id goes along with the sign-in so the server can hand its cart and addresses to the account.
  React.useEffect(() => {
    if (!open) return;
    createClient().auth.getUser().then(({ data }) => setGuestId(data.user?.is_anonymous ? data.user.id : "")).catch(() => {});
  }, [open]);
  // Scroll lock (iOS-safe), Escape, focus trap, focus return and Back-closes-it — shared with Modal.
  const dialogRef = useDialog(open, onClose);
  if (!open || !hydrated) return null;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-ink/50 animate-fade-in motion-reduce:animate-none" onClick={onClose} aria-hidden="true" />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="login-modal-title" aria-describedby={title ? "login-modal-purpose" : undefined} tabIndex={-1}
        className="relative grid w-full max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl bg-card shadow-float outline-none animate-slide-up motion-reduce:animate-none sm:max-w-[400px] sm:rounded-3xl md:max-w-[780px] md:grid-cols-[minmax(0,1fr)_400px] md:overflow-hidden">
        {/* The photo sits beside the form from md up and fills its side; phones keep the compact sheet. */}
        <div className="relative hidden md:block" aria-hidden><LoginArt className="absolute inset-0 h-full w-full" /></div>
        <div className="min-w-0 px-5 pb-[calc(1.25rem+var(--safe-bottom))] pt-5 sm:px-7 sm:pb-6 sm:pt-6 md:max-h-[92dvh] md:overflow-y-auto">
        <div className="flex justify-end">
          <button type="button" onClick={onClose} aria-label="Close" className="tap -mr-1 -mt-1 flex h-11 w-11 items-center justify-center rounded-full border border-line-2 text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-600"><X className="h-5 w-5" aria-hidden /></button>
        </div>

        {/* One plain headline, the delivery time from the settings picked out in the brand colour. */}
        {step === "mobile" ? <p className="-mt-2 flex justify-center"><span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">Best Offers • Daily Savings</span></p> : null}
        <h2 id="login-modal-title" className={cn("font-display font-extrabold leading-tight tracking-tight text-ink", step === "otp" ? "-mt-4 pr-12 text-left text-[24px]" : "mt-3 text-center text-[24px] sm:text-[26px]")}>
          {step === "otp" ? "OTP Verification" : <>Your daily Kirana delivered in <span className="whitespace-nowrap text-brand-600">{eta}</span></>}
        </h2>
        {step === "mobile" ? <p className="mt-1.5 text-center text-sm text-ink-2">Shop smarter with great deals and fast delivery.</p> : null}
        {title ? <p id="login-modal-purpose" className="sr-only">{title}</p> : null}

        {step === "mobile" ? (
          <form className="mt-6 space-y-3" onSubmit={(e) => { e.preventDefault(); void sendOtp(); }} noValidate>
            <label className="flex h-14 items-center gap-3 rounded-xl border-[1.5px] border-ink bg-card px-3.5 focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20">
              <span className="flex shrink-0 items-center gap-1.5 border-r border-line-2 pr-3 text-base font-semibold text-ink"><span aria-hidden>🇮🇳</span>+91</span>
              <input name="mobile" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} value={mobile} autoFocus disabled={!env.phoneAuthEnabled}
                onChange={(e) => { setMobile(e.target.value.replace(/\D/g, "").slice(0, 10)); setError(null); }}
                placeholder="Enter Phone Number" aria-label="Mobile number" className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-4 disabled:opacity-60" />
            </label>
            {env.phoneAuthEnabled ? null : <Alert tone="warning">Sign-in by OTP is not switched on for this site yet.</Alert>}
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Button type="submit" size="lg" fullWidth className="h-13 rounded-xl text-base" disabled={mobile.length !== 10 || !env.phoneAuthEnabled} loading={busy}>Continue</Button>
          </form>
        ) : (
          <div className="mt-2 space-y-4">
            <p className="flex flex-wrap items-center gap-1 text-[15px] text-ink-2">OTP has been sent to <span className="font-medium text-ink">+91 {mobile}</span>
              <button type="button" onClick={() => { setStep("mobile"); setOtp(""); setError(null); }} aria-label="Change mobile number" className="tap -my-2 inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink pointer-coarse:h-11 pointer-coarse:w-11"><Pencil className="h-4 w-4" aria-hidden /></button></p>
            {/* The code is checked as soon as the sixth digit is in; a wrong one clears the boxes and says why. */}
            <OtpInput look="plain" value={otp} onChange={(v) => { setOtp(v); setError(null); if (v.length === 6) void verifyOtp(v); }} autoFocus disabled={busy} className="pt-2" />
            {busy ? <p className="flex items-center gap-2 text-sm text-ink-2" role="status"><span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600 motion-reduce:animate-none" aria-hidden />Checking the code…</p> : null}
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <p className="text-[15px] text-ink-2" aria-live="polite">
              {cooldown > 0 ? <>Resend OTP in <span className="font-bold tabular-nums text-ink">{cooldown}s</span></> : <button type="button" onClick={() => void sendOtp()} disabled={busy} className="tap -ml-1 min-h-11 px-1 font-semibold text-brand-700 hover:underline">Resend OTP</button>}
            </p>
          </div>
        )}

        {step === "mobile" ? <p className="mt-4 text-center text-[13px] leading-relaxed text-ink-3">By continuing, you agree to our<br /><Link href="/terms" target="_blank" className="font-semibold text-brand-700 hover:underline">Terms of Use</Link> &amp; <Link href="/privacy" target="_blank" className="font-semibold text-brand-700 hover:underline">Privacy Policy</Link></p> : null}

        <div className={cn("rounded-2xl bg-surface-2 px-4 py-4", step === "otp" ? "mt-10" : "mt-6")}>
          <p className="text-center text-[13px] text-ink-2">Order faster and easier every time with the Merta Deal app</p>
          <InstallButtons className="mt-3 flex flex-nowrap justify-center gap-2 space-y-0 [&>p]:hidden [&_a]:max-w-[calc(50%-4px)]!" />
        </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
