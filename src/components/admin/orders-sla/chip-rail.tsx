"use client";
import * as React from "react";

/**
 * A row of link chips that scrolls sideways inside itself (never the page) and keeps the chosen chip
 * in view: the chip marked `aria-current="page"` is brought to the middle of the row when the row
 * first shows and whenever `current` changes. Only the row's own `scrollLeft` moves, so the page
 * stays where the admin left it. The chips themselves are server-rendered links passed as children.
 */
export function ChipRail({ label, current, className, children }: { label: string; /** The chosen chip's value: a change re-centres the row. */ current: string; className?: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLElement>(null);
  const shown = React.useRef(false);
  React.useEffect(() => {
    const rail = ref.current;
    const on = rail?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!rail || !on) return;
    const a = on.getBoundingClientRect(); const b = rail.getBoundingClientRect();
    const left = rail.scrollLeft + (a.left - b.left) - (b.width - a.width) / 2;
    const calm = !shown.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    shown.current = true;
    rail.scrollTo({ left: Math.max(0, left), behavior: calm ? "auto" : "smooth" });
  }, [current]);
  return <nav ref={ref} aria-label={label} className={className}>{children}</nav>;
}
