/** Spoken turns for the in-app navigation; kept apart so the delivery screen can prime the voice without loading the map. */
export const VOICE_KEY = "md-rider-nav-voice";

/** Call inside the Navigate tap: iPhones only let a page speak after it has spoken once inside a gesture. */
export function primeNavVoice(text: string, lang: string) {
  try { if (localStorage.getItem(VOICE_KEY) === "off") return; } catch { /* default on */ }
  speak(text, lang);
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

