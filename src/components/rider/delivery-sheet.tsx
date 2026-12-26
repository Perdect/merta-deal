"use client";
import * as React from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";

export type SheetSnap = "collapsed" | "half" | "full";
const ORDER: SheetSnap[] = ["collapsed", "half", "full"];

/**
 * The sheet over the ride map (owner's brief, 26 Dec 2026): it rests at one of three heights and the map above
 * it stays a live map the whole time.
 *   collapsed  `head` + `foot` only: who the delivery is for, how far, and the step's buttons
 *   half       adds the first part of `children` (address, payment)
 *   full       everything, scrolling inside the sheet
 * Dragging the head moves it and it settles on the nearest of the three; the round arrow at its top right is
 * the same thing for a rider who cannot or does not want to drag (and for a keyboard): it steps up, and from
 * the top steps back down. `foot` never leaves the screen, so the step's one button is in reach at every height.
 * `onVisible` reports how much of the box the sheet covers (never more than the half height), so the map can
 * keep its pins and route above it.
 */
export function DeliverySheet({ boxHeight, head, foot, children, onVisible, initial = "half", moreLabel, lessLabel, label }: {
  /** The height of the box the sheet lives in (map + sheet). */ boxHeight: number;
  head: React.ReactNode; foot: React.ReactNode; children: React.ReactNode;
  onVisible?: (px: number) => void; initial?: SheetSnap;
  moreLabel: string; lessLabel: string; label: string;
}) {
  const headRef = React.useRef<HTMLDivElement>(null);
  const footRef = React.useRef<HTMLDivElement>(null);
  const [parts, setParts] = React.useState<{ head: number; foot: number } | null>(null);
  React.useLayoutEffect(() => {
    const h = headRef.current, f = footRef.current;
    if (!h || !f) return;
    const read = () => setParts((cur) => { const next = { head: h.offsetHeight, foot: f.offsetHeight }; return cur && cur.head === next.head && cur.foot === next.foot ? cur : next; });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(h); ro.observe(f);
    return () => ro.disconnect();
  }, []);

  const collapsed = parts ? parts.head + parts.foot : 0;
  const full = Math.max(collapsed, boxHeight - 10);
  const half = Math.min(full, Math.max(collapsed + 128, Math.round(boxHeight * 0.58)));
  const heightOf = (s: SheetSnap) => (s === "collapsed" ? collapsed : s === "half" ? half : full);
  // A short screen has no room for a middle height: there the sheet is either small or open.
  const snaps: SheetSnap[] = half >= full - 24 ? ["collapsed", "full"] : ORDER;

  const [snap, setSnap] = React.useState<SheetSnap>(initial);
  // Until the rider moves the sheet it follows `initial`: the room for it can change after it opens (a second
  // order's switch or a new request's row appears above the map). Once moved, it stays where the rider put it.
  const [touched, setTouched] = React.useState(false);
  const [seen, setSeen] = React.useState(initial);
  if (seen !== initial) { setSeen(initial); if (!touched) setSnap(initial); }
  const [drag, setDrag] = React.useState<number | null>(null);
  const target = heightOf(snap);
  const visible = Math.min(target, half);
  React.useEffect(() => { if (parts) onVisible?.(visible); }, [visible, parts]); // eslint-disable-line react-hooks/exhaustive-deps

  // Up one height at a time; from the top, back to the smallest.
  const step = () => { setTouched(true); setSnap((s) => (s === "full" || !snaps.includes(s) ? "collapsed" : snaps[snaps.indexOf(s) + 1])); };

  const st = React.useRef<{ y: number; h: number; moved: boolean; last: number } | null>(null);
  const clamp = (v: number) => Math.max(collapsed, Math.min(full, v));
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button || !parts) return;
    // A tap on Call, or on the arrow, is that control's own.
    if ((e.target as HTMLElement).closest("a,button")) return;
    st.current = { y: e.clientY, h: target, moved: false, last: target };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = st.current; if (!s) return;
    const dy = e.clientY - s.y;
    if (!s.moved && Math.abs(dy) < 6) return;
    s.moved = true; s.last = clamp(s.h - dy);
    setDrag(s.last);
  };
  const up = () => {
    const s = st.current; st.current = null;
    if (!s) return;
    setDrag(null);
    if (!s.moved) return;
    // The nearest of the three; a short, deliberate pull that stayed nearest to where it began still moves one step.
    let best: SheetSnap = snap;
    for (const o of snaps) if (Math.abs(heightOf(o) - s.last) < Math.abs(heightOf(best) - s.last)) best = o;
    if (best === snap && Math.abs(s.last - s.h) > 32) {
      const i = snaps.indexOf(snap) + (s.last > s.h ? 1 : -1);
      if (i >= 0 && i < snaps.length) best = snaps[i];
    }
    setTouched(true);
    setSnap(best);
  };

  const h = drag ?? target;
  const top = (snap === "full" || !snaps.includes(snap)) && drag == null;
  return (
    <section aria-label={label} data-snap={snap}
      className={cn("absolute inset-x-0 bottom-0 z-10 flex flex-col overflow-hidden rounded-t-[26px] bg-card shadow-sheet", drag == null && "motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-out")}
      style={parts ? { height: h } : { maxHeight: "70%" }}>
      <div ref={headRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="relative shrink-0 cursor-grab touch-none select-none active:cursor-grabbing">
        <span className="mx-auto mt-2 block h-[5px] w-10 rounded-full bg-line-2" aria-hidden />
        <button type="button" onClick={step} aria-label={top ? lessLabel : moreLabel} aria-expanded={snap !== "collapsed"}
          className="absolute right-3 top-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-ink-2 active:bg-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
          {top ? <ChevronDown className="h-5 w-5" aria-hidden /> : <ChevronUp className="h-5 w-5" aria-hidden />}
        </button>
        {head}
      </div>
      {/* Nothing in here can be reached while it has no height. */}
      {/* The padding is on the inner box: on this one it would be height the smallest sheet does not have, and the foot would be pushed off it. */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" inert={snap === "collapsed" && drag == null}><div className="px-4 pb-3">{children}</div></div>
      <div ref={footRef} className="shrink-0 border-t border-line bg-card px-4 pb-2.5 pt-2.5">{foot}</div>
    </section>
  );
}

/**
 * The height left for a map-first screen: from where `ref` starts down to the top of the rider app's tab bar.
 * Measured, not assumed: the top bar grows a line when location has a problem, and banners can sit above the
 * screen. Null until measured. In the desktop column (640 px and up) the app's frame is the scroller.
 */
export function useFillHeight(ref: React.RefObject<HTMLElement | null>, min = 380) {
  const [h, setH] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const app = el.closest<HTMLElement>(".rider-app");
      const framed = Boolean(app) && getComputedStyle(app!).overflowY === "auto";
      const view = framed ? app!.clientHeight : window.innerHeight;
      const top = framed ? el.getBoundingClientRect().top - app!.getBoundingClientRect().top + app!.scrollTop : el.getBoundingClientRect().top + window.scrollY;
      // The tab bar's own height, with the phone's bottom inset in it.
      const bar = app?.querySelector<HTMLElement>("nav.fixed")?.offsetHeight ?? 68;
      setH(Math.max(min, Math.round(view - top - bar)));
    };
    measure();
    window.addEventListener("resize", measure);
    const ro = new ResizeObserver(measure);
    // The top bar grows a line when location has a problem, and what sits above the box (a second order, a new
    // request) comes and goes: both move the box without resizing the window.
    for (const part of [el.closest("main"), el.closest(".rider-app")?.querySelector("header"), el.parentElement]) if (part) ro.observe(part);
    return () => { window.removeEventListener("resize", measure); ro.disconnect(); };
  }, [ref, min]);
  return h;
}
