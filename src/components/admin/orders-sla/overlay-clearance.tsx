"use client";
import * as React from "react";

/**
 * Blank space at the end of the order panel, as tall as whatever is floating over the bottom of the
 * screen right now, so the panel's last rows and buttons can always be scrolled clear of it.
 *
 * What floats there is the admin's alert corner (the ringing new-order / service-request popup, or its
 * minimised pill), which sits above every panel on purpose. It is found by the inline style it is
 * positioned with (`--admin-bottom-nav`), measured, and re-measured when it changes; with nothing
 * showing, or if it cannot be found, the space is zero.
 */
export function OverlayClearance() {
  const [height, setHeight] = React.useState(0);
  React.useEffect(() => {
    const measure = () => {
      let h = 0;
      document.querySelectorAll<HTMLElement>('[style*="--admin-bottom-nav"]').forEach((dock) => {
        if (getComputedStyle(dock).position !== "fixed") return;
        const r = dock.getBoundingClientRect();
        if (r.height > 0) h = Math.max(h, Math.ceil(window.innerHeight - r.top) + 8);
      });
      setHeight((prev) => (prev === h ? prev : h));
    };
    // The popup is added, removed, minimised and paged without any event this panel hears: watch the page,
    // and measure at most once a frame however much of it changes.
    let frame = 0;
    const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); }); };
    soon();
    const watch = new MutationObserver(soon);
    watch.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", soon);
    return () => { watch.disconnect(); window.removeEventListener("resize", soon); if (frame) cancelAnimationFrame(frame); };
  }, []);
  return height ? <div aria-hidden style={{ height }} /> : null;
}
