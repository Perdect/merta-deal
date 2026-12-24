/** Spoken turns for the in-app navigation; kept apart so the delivery screen can prime the voice without loading the map. */
export const VOICE_KEY = "md-rider-nav-voice";

/** Call inside the Navigate tap: iPhones only let a page speak after it has spoken once inside a gesture. */
export function primeNavVoice(text: string, lang: string) {
  try { if (localStorage.getItem(VOICE_KEY) === "off") return; } catch { /* default on */ }
  speak(text, lang);
}

/**
 * A silent utterance inside a tap that is not the Navigate button (collecting the order opens the navigation by
 * itself a moment later, after the server answered, when the gesture is over). Best effort: where it does not
 * unlock the voice, every turn is still on the screen and the rider can tap the sound button there.
 */
export function unlockNavVoice() {
  try {
    if (localStorage.getItem(VOICE_KEY) === "off") return;
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(".");
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch { /* no voice on this phone */ }
}

export function speak(text: string, lang: string) {
  try {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "hi" ? "hi-IN" : "en-IN";
    u.rate = 1;
    window.speechSynthesis.speak(u);
  } catch { /* no voice on this phone: the screen still shows every turn */ }
}

