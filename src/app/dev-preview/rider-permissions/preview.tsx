"use client";
import * as React from "react";
import { PortalTheme } from "@/components/shared/portal-theme";
import { cn } from "@/lib/utils";
import type { RiderLang } from "@/lib/rider-i18n";
import {
  CameraDisclosureBody, CameraDisclosureSheet, DisclosureActions, LocationDisclosureBody, LocationDisclosureSheet, LocationOffBanner,
  disclosureWords, locationDeclinedLine, LOCATION_CONSENT_KEY, LOCATION_CONSENT_VERSION, CAMERA_CONSENT_KEY, CAMERA_CONSENT_VERSION,
} from "@/components/rider/permission-disclosure";

type Kind = "location" | "camera";
const LANGS: RiderLang[] = ["en", "hi"];
/** Sample mode: every button only records which one was tapped. No permission is requested and nothing is stored. */
export function Preview() {
  const [sheet, setSheet] = React.useState<{ kind: Kind; lang: RiderLang } | null>(null);
  const [last, setLast] = React.useState("nothing tapped yet");
  const answer = (kind: Kind, lang: RiderLang, what: string) => { setLast(`${kind} · ${lang} · ${what}`); setSheet(null); };
  return (
    <div className="theme-rider contents">
      <PortalTheme portal="rider" />
      <div className="min-h-dvh bg-surface px-4 py-6">
        <div className="mx-auto max-w-5xl">
          <p className="font-mono text-[12px] uppercase tracking-wide text-ink-3" data-preview-only>Preview · sample mode</p>
          <h1 className="mt-1 font-display text-2xl font-extrabold text-ink">Rider permission disclosures</h1>
          <p className="mt-1 max-w-3xl text-sm text-ink-2">
            What a delivery partner reads before the phone asks for location (first Go online on a phone) and before the first delivery photo.
            Buttons here send nothing and ask the phone for nothing. Keys on the phone: <code>{LOCATION_CONSENT_KEY}</code> (v{LOCATION_CONSENT_VERSION}), <code>{CAMERA_CONSENT_KEY}</code> (v{CAMERA_CONSENT_VERSION}).
          </p>
          <p className="mt-2 text-sm font-semibold text-ink" role="status">Last tap: {last}</p>

          {(["location", "camera"] as Kind[]).map((kind) => (
            <section key={kind} className="mt-8">
              <h2 className="font-display text-lg font-bold text-ink">{kind === "location" ? "Location disclosure" : "Camera disclosure (delivery photo)"}</h2>
              <div className="mt-3 grid gap-5 md:grid-cols-2">
                {LANGS.map((lang) => {
                  const h = disclosureWords(kind, lang);
                  return (
                    <div key={lang} lang={lang === "hi" ? "hi" : "en-IN"} className={cn("mx-auto w-full max-w-[430px] overflow-hidden rounded-[24px] bg-card shadow-card", lang === "hi" && "font-hindi")}>
                      <div className="px-5 pt-4">
                        <p className="font-mono text-[11px] uppercase tracking-wide text-ink-3">{lang === "hi" ? "Hindi" : "English"}</p>
                        <h3 className="mt-1 text-lg font-bold text-ink">{h.title}</h3>
                      </div>
                      <div className="px-5 pb-4">{kind === "location" ? <LocationDisclosureBody lang={lang} /> : <CameraDisclosureBody lang={lang} />}</div>
                      <div className="border-t border-line bg-surface px-5 py-3">
                        <DisclosureActions agree={h.agree} later={h.later} note={h.note} onAgree={() => answer(kind, lang, "agree")} onLater={() => answer(kind, lang, "not now")} />
                        <button type="button" onClick={() => setSheet({ kind, lang })} className="mt-3 min-h-11 w-full rounded-xl border border-dashed border-line-2 text-sm font-semibold text-ink-2">Open as the real sheet</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          <section className="mt-8">
            <h2 className="font-display text-lg font-bold text-ink">After “Not now”</h2>
            <p className="mt-1 text-sm text-ink-2">Under the Go online button (the rider stays offline), and on top of the screen for a rider who is already online or on a delivery.</p>
            <div className="mt-3 grid gap-5 md:grid-cols-2">
              {LANGS.map((lang) => (
                <div key={lang} lang={lang === "hi" ? "hi" : "en-IN"} className={cn("mx-auto w-full max-w-[430px] space-y-3", lang === "hi" && "font-hindi")}>
                  <p role="alert" className="rounded-2xl bg-danger-50 px-3.5 py-3 text-left text-[15px] font-semibold text-danger">{locationDeclinedLine(lang)}</p>
                  <LocationOffBanner lang={lang} onTurnOn={() => setSheet({ kind: "location", lang })} className="mb-0" />
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
      <LocationDisclosureSheet open={sheet?.kind === "location"} lang={sheet?.lang ?? "en"} onAgree={() => sheet && answer("location", sheet.lang, "agree (sheet)")} onLater={() => sheet && answer("location", sheet.lang, "not now (sheet)")} />
      <CameraDisclosureSheet open={sheet?.kind === "camera"} lang={sheet?.lang ?? "en"} onAgree={() => sheet && answer("camera", sheet.lang, "agree (sheet)")} onLater={() => sheet && answer("camera", sheet.lang, "not now (sheet)")} />
    </div>
  );
}
