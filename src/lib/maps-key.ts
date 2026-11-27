"use client";
import * as React from "react";

/**
 * Google reports a refused key (wrong key, a referrer it does not allow, billing) by calling
 * `window.gm_authFailure` — once per page, and the loader's own status does not change. The answer is
 * remembered here so a map opened later on the same page load knows it too.
 */
let keyRefused = false;
const refusedListeners = new Set<() => void>();
export function watchKeyRefusal(onRefused: () => void) {
  if (keyRefused) { onRefused(); return () => {}; }
  refusedListeners.add(onRefused);
  const w = window as unknown as { gm_authFailure?: () => void; __mdAuthHooked?: boolean };
  if (!w.__mdAuthHooked) {
    w.__mdAuthHooked = true;
    const prev = w.gm_authFailure;
    w.gm_authFailure = () => { prev?.(); keyRefused = true; for (const l of refusedListeners) l(); };
  }
  return () => { refusedListeners.delete(onRefused); };
}

/** True once Google has refused the key on this page load (re-renders when that happens). */
export function useKeyRefused() {
  const [refused, setRefused] = React.useState(false);
  React.useEffect(() => watchKeyRefusal(() => setRefused(true)), []);
  return refused;
}

/**
 * Installs the listener before Google's script loads, so a refusal that happens while the first map is
 * drawing is remembered for every map opened later on the page. Safe to call any number of times.
 */
export function listenForKeyRefusal() {
  if (typeof window !== "undefined") watchKeyRefusal(() => {});
}

/** Whether Google has refused the key so far on this page load (read at the moment, e.g. in onTilesLoaded). */
export function isKeyRefused() { return keyRefused; }
