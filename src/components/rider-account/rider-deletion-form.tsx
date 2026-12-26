"use client";
import * as React from "react";
import { CheckCircle2, Mail } from "lucide-react";
import { Alert, Button, Checkbox, Input, Textarea } from "@/components/ui";
import { submitRiderDeletionRequestAction } from "@/lib/actions/rider-deletion";
import { site } from "@/config/site";

const mailHref = `mailto:${site.supportEmail}?subject=${encodeURIComponent("Delete my MD Rider account")}`;

type Fields = { name: string; contact: string; reason: string; confirm: boolean; website: string };
type Errors = Partial<Record<"name" | "contact" | "confirm", string>>;

/** The same rules the server applies, so a slip is caught before anything is sent. */
function check(f: Fields): Errors {
  const e: Errors = {};
  if (f.name.trim().length < 2) e.name = "Enter your name as it is on your delivery partner account.";
  const c = f.contact.trim();
  if (!c) e.contact = "Enter your registered mobile number or your sign-in email address.";
  else if (c.includes("@")) { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c)) e.contact = "Enter a valid email address, or your 10-digit mobile number."; }
  else { const d = c.replace(/\D/g, ""); if (d.length > 12 || !/^[6-9]\d{9}$/.test(d.slice(-10))) e.contact = "Enter your registered 10-digit mobile number, or your sign-in email address."; }
  if (!f.confirm) e.confirm = "Tick the box to confirm that you want your delivery partner account deleted.";
  return e;
}

/**
 * The account deletion request form of the public page `/rider-delete-account`: no sign-in, no app.
 *
 * `switchedOn` is false on a database without migration 0084: the form is then not offered at all and the
 * page says so, with the support email. `days` is the owner's setting; a time is printed only when it is
 * above zero. `sample` is the development preview's mode: the button shows the received state and sends
 * nothing.
 *
 * What the person is told after sending never says whether an account was found: the server answers the
 * same for every well-formed request, so this page cannot be used to find out who is a delivery partner.
 */
export function RiderDeletionForm({ switchedOn, days = 0, sample, initialState }: { switchedOn: boolean; days?: number; sample?: boolean; /** Preview only. */ initialState?: "sent" | "error" }) {
  const [f, setF] = React.useState<Fields>({ name: "", contact: "", reason: "", confirm: false, website: "" });
  const [errors, setErrors] = React.useState<Errors>({});
  const [serverError, setServerError] = React.useState<string | null>(initialState === "error" ? "We cannot take more requests on this page right now. Please write to us by email instead." : null);
  const [sent, setSent] = React.useState(initialState === "sent");
  const [pending, startTransition] = React.useTransition();
  const doneRef = React.useRef<HTMLDivElement>(null);
  const errorRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => { if (sent && !initialState) doneRef.current?.focus(); }, [sent, initialState]);

  if (!switchedOn) {
    return (
      <Alert tone="warning" title="Deletion requests on this page are not switched on yet">
        <p>Until they are, please email <a href={mailHref} className="font-semibold underline">{site.supportEmail}</a> from your registered email address, or tell us your registered mobile number in the email. We confirm with you on the registered number before anything is deleted.</p>
        <Button href={mailHref} variant="outline" size="sm" className="mt-3"><Mail className="h-4 w-4" aria-hidden /> Email {site.supportEmail}</Button>
      </Alert>
    );
  }

  if (sent) {
    return (
      <div ref={doneRef} tabIndex={-1} role="status" className="rounded-lg border border-success/20 bg-success-50 p-4 outline-none sm:p-5">
        <p className="flex items-center gap-2 font-display text-lg font-bold text-ink"><CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden /> We have received your request</p>
        <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-ink-2">
          <p>Nothing has been deleted yet. If these details belong to a delivery partner account, our team will call the mobile number registered on that account to confirm that the request is yours.</p>
          <p>After that we settle anything still open (cash to hand over, earnings to pay out) and delete the account.{days > 0 ? <> We complete it within {days} {days === 1 ? "day" : "days"} of confirming it is you.</> : null}</p>
          <p>If you do not hear from us, or the registered number no longer works, write to <a href={mailHref} className="font-semibold text-brand-700 underline">{site.supportEmail}</a>.</p>
        </div>
      </div>
    );
  }

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => { setF((p) => ({ ...p, [k]: v })); if (k in errors) setErrors((p) => ({ ...p, [k]: undefined })); };

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (pending) return;
    const found = check(f);
    setErrors(found);
    setServerError(null);
    const first = (["name", "contact", "confirm"] as const).find((k) => found[k]);
    if (first) { document.getElementById(`rdel-${first}`)?.focus(); return; }
    if (sample) { setSent(true); return; }
    startTransition(async () => {
      try {
        const r = await submitRiderDeletionRequestAction({ name: f.name, contact: f.contact, reason: f.reason, confirm: f.confirm }, f.website);
        if (r.ok) setSent(true);
        else { setServerError(r.error); requestAnimationFrame(() => errorRef.current?.focus()); }
      } catch {
        setServerError(`The request could not be sent. Check your internet connection and try again, or email ${site.supportEmail}.`);
        requestAnimationFrame(() => errorRef.current?.focus());
      }
    });
  }

  return (
    <form onSubmit={submit} noValidate className="relative space-y-4 rounded-lg border border-line bg-card p-4 shadow-card sm:p-5" aria-labelledby="rdel-form-h">
      <h3 id="rdel-form-h" className="font-display text-base font-bold text-ink">Account deletion request</h3>
      {serverError ? <div ref={errorRef} tabIndex={-1} className="outline-none"><Alert tone="danger" title="Your request was not sent">{serverError}</Alert></div> : null}
      <Input id="rdel-name" label="Your name" required autoComplete="name" maxLength={80} value={f.name} onChange={(e) => set("name", e.target.value)} error={errors.name}
        hint="As it is on your delivery partner account." />
      <Input id="rdel-contact" label="Registered mobile number or sign-in email" required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={120} inputMode="email"
        value={f.contact} onChange={(e) => set("contact", e.target.value)} error={errors.contact}
        hint="The mobile number we have for you as a delivery partner, or the email address you sign in to MD Rider with." />
      <Textarea id="rdel-reason" label="Reason (optional)" maxLength={500} rows={3} value={f.reason} onChange={(e) => set("reason", e.target.value)}
        hint="You do not have to give one." />
      <div>
        <Checkbox id="rdel-confirm" checked={f.confirm} onChange={(e) => set("confirm", e.target.checked)} aria-invalid={Boolean(errors.confirm)} aria-describedby={errors.confirm ? "rdel-confirm-error" : undefined}
          className="items-start [&>input]:mt-0.5 [&>input]:shrink-0"
          label={<span>I am this delivery partner and I want my MD Rider account and personal data deleted. I understand that this cannot be undone once it is done.</span>} />
        {errors.confirm ? <p id="rdel-confirm-error" className="mt-1.5 text-sm font-medium text-danger">{errors.confirm}</p> : null}
      </div>
      {/* Bots fill every field; people never see this one. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set("website", e.target.value)} /></label></div>
      <Button type="submit" loading={pending} fullWidth size="lg">Submit deletion request</Button>
      <p className="text-xs text-ink-3">Sending this form deletes nothing by itself. We first confirm with you on the registered mobile number.{sample ? " Preview: nothing is sent." : ""}</p>
    </form>
  );
}
