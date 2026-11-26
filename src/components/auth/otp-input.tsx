"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Six OTP boxes drawn over one real input, so the keyboard, paste and the phone's
 * "one-time-code" autofill all work as with a plain field while it looks like the familiar boxes.
 */
export function OtpInput({ value, onChange, length = 6, autoFocus, disabled, className, look = "brand" }: {
  value: string; onChange: (v: string) => void; length?: number; autoFocus?: boolean; disabled?: boolean; className?: string;
  /** `brand`: green focus (the /login page). `plain`: grey boxes, the one being typed in outlined dark (the cart's sign-in box). */
  look?: "brand" | "plain";
}) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [focused, setFocused] = React.useState(false);
  const active = Math.min(value.length, length - 1);
  return (
    <div className={cn("relative", className)} onClick={() => ref.current?.focus()}>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }} aria-hidden>
        {Array.from({ length }).map((_, i) => (
          <div key={i} className={cn(look === "plain"
              ? cn("flex h-12 items-center justify-center rounded-lg border-[1.5px] font-display text-xl font-bold text-ink transition-colors", focused && i === active ? "border-ink bg-card" : value[i] ? "border-line-2 bg-card" : "border-transparent bg-surface-2")
              : cn("flex h-14 items-center justify-center rounded-xl border-2 bg-surface-2 font-display text-2xl font-bold text-ink transition-colors", focused && i === active ? "border-brand-600 bg-card" : "border-transparent", value[i] ? "bg-card" : ""))}>
            {value[i] ?? ""}
            {focused && i === active && !value[i] ? <span className={cn("h-6 w-0.5 animate-pulse", look === "plain" ? "bg-ink" : "bg-brand-600")} /> : null}
          </div>
        ))}
      </div>
      <input ref={ref} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, length))}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} autoFocus={autoFocus} disabled={disabled}
        type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={length} aria-label={`${length}-digit OTP`}
        className="absolute inset-0 h-full w-full cursor-text opacity-0" />
    </div>
  );
}
