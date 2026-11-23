/**
 * A short buzz under the finger for the taps that matter: adding to the cart, changing a quantity, switching
 * category, placing an order. Felt, not seen, so it never replaces the visible change it goes with.
 *
 * Two routes, because phones differ:
 *  - Android (Chrome, and the installed app): the Vibration API, `navigator.vibrate`.
 *  - iPhone: Safari has no Vibration API. From iOS 17.4 a native switch control (`<input type="checkbox"
 *    switch>`) gives the system's light tick when it flips, so a hidden one is flipped through its label.
 *    It only fires as part of the tap itself, which is why callers buzz at the tap and not after the
 *    server has answered. On an older iPhone, or if Apple changes this, nothing happens and nothing breaks.
 *
 * Everything is best effort and silent: no vibration motor, a desktop, the phone's own "vibration off"
 * setting or a blocked call all simply mean no buzz. Call it from a tap handler in a client component.
 */
export type Haptic = "tick" | "tap" | "success" | "warn";

/** Milliseconds for the Vibration API. Kept short: a tick should feel like a click, not a notification. */
const PATTERN: Record<Haptic, number | number[]> = {
  tick: 8,
  tap: 14,
  success: [12, 50, 22],
  warn: [28, 60, 28],
};
/** How many switch flips stand in for each kind on an iPhone (one flip is one light tick). */
const FLIPS: Record<Haptic, number> = { tick: 1, tap: 1, success: 2, warn: 3 };

let switchLabel: HTMLLabelElement | null = null;

/** The hidden switch, made once and kept: off-screen, out of the tab order and out of the accessibility tree. */
function iosSwitch(): HTMLLabelElement | null {
  if (typeof document === "undefined") return null;
  if (switchLabel?.isConnected) return switchLabel;
  const label = document.createElement("label");
  label.setAttribute("aria-hidden", "true");
  label.style.cssText = "position:fixed;left:-100px;top:-100px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  input.tabIndex = -1;
  label.appendChild(input);
  document.body.appendChild(label);
  switchLabel = label;
  return label;
}

const isIos = () => typeof navigator !== "undefined"
  && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export function haptic(kind: Haptic = "tick") {
  try {
    if (typeof navigator === "undefined") return;
    if (typeof navigator.vibrate === "function") { navigator.vibrate(PATTERN[kind]); return; }
    if (!isIos()) return;
    const label = iosSwitch();
    if (!label) return;
    label.click();
    for (let i = 1; i < FLIPS[kind]; i++) window.setTimeout(() => { try { label.click(); } catch { /* best effort */ } }, i * 90);
  } catch { /* best effort: a buzz is never worth an error */ }
}
