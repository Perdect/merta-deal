import Link from "next/link";
import Image from "next/image";
import { MoonStar } from "lucide-react";
import type { NightTile } from "@/lib/data/home";
import { hourLabel } from "@/lib/slots";
import { cn } from "@/lib/utils";

/**
 * "Late Night": a dark block on the home for the things people want after dinner. Every tile comes from
 * the live catalogue (`HomeData.night`): its photos are products that can be ordered now and it opens the
 * search that lists them. Nothing is typed in by hand, so a tile disappears with its last product, and with
 * fewer than three tiles the block is left out.
 *
 * The line under the title is the shop's own closing time from the `business_hours` setting ("Order till
 * 12 midnight"). Without usable hours it makes no promise about time at all.
 */
export function LateNight({ tiles, hours }: { tiles: NightTile[]; hours?: { open?: string; close?: string } | null }) {
  const shown = tiles.slice(0, 6);
  if (shown.length < 3) return null;
  const till = closingLabel(hours?.close);
  return (
    <section aria-labelledby="late-night-title" className="relative isolate overflow-hidden bg-[linear-gradient(180deg,#0A1030_0%,#131C52_55%,#1B2A78_100%)] px-4 pb-4 pt-5 text-white sm:rounded-3xl sm:px-6 sm:pb-6 sm:pt-7">
      {/* A night sky: small stars and a soft glow behind the title. Decoration only. */}
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 opacity-80" style={{ backgroundImage: STARS }} />
      <span aria-hidden className="pointer-events-none absolute left-1/2 top-0 -z-10 h-40 w-[80%] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(96,165,250,0.35),transparent)]" />

      <div className="reveal mb-4 text-center sm:mb-5">
        <p className="flex items-center justify-center gap-2">
          <MoonStar className="h-5 w-5 text-amber-200 motion-safe:animate-pulse-soft" strokeWidth={1.8} aria-hidden />
          <span className="text-[11px] font-bold uppercase tracking-[0.28em] text-sky-200/90">After dark</span>
        </p>
        <h2 id="late-night-title" className="mt-1 font-display text-[30px] font-extrabold uppercase leading-none tracking-tight text-sky-100 [text-shadow:0_0_6px_rgba(125,211,252,0.9),0_0_22px_rgba(56,189,248,0.65),0_0_42px_rgba(59,130,246,0.5)] sm:text-4xl">
          Late Night <span className="text-pink-200 [text-shadow:0_0_6px_rgba(249,168,212,0.9),0_0_22px_rgba(244,114,182,0.6)]">Store</span>
        </h2>
        <p className="mt-2 text-xs text-sky-100/80 sm:text-sm">{till ? `Order till ${till}. Snacks, drinks and more to your door.` : "Snacks, drinks and more to your door."}</p>
      </div>

      <ul className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:grid-cols-6">
        {shown.map((t) => (
          <li key={t.key} className="reveal min-w-0">
            <Link href={t.href} aria-label={`${t.label}: see what is available`}
              className="group flex h-full flex-col overflow-hidden rounded-2xl bg-[linear-gradient(180deg,#FFFFFF_0%,#F1F4FB_100%)] px-1.5 pt-2.5 text-ink shadow-[0_8px_20px_rgba(2,6,23,0.35)] transition duration-200 hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 motion-reduce:transform-none motion-reduce:transition-none">
              <span className="flex min-h-[2.3em] items-center justify-center px-0.5 text-center text-[12.5px] font-bold leading-[1.15] sm:text-sm">{t.label}</span>
              <span className={cn("mt-1 grid flex-1 items-end gap-0.5 pb-1.5", t.images.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
                {t.images.map((src) => (
                  // Shop photos are not all cut-outs: some carry a pale backdrop. Multiply lets that melt into the tile, and the rounded frame keeps the rest tidy.
                  <span key={src} className="relative block h-[74px] overflow-hidden rounded-xl sm:h-[92px]">
                    <Image src={src} alt="" fill sizes="(max-width: 640px) 15vw, 90px" className="object-contain object-bottom mix-blend-multiply transition-transform duration-300 group-hover:scale-[1.05] motion-reduce:transform-none" />
                  </span>
                ))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A handful of fixed stars; positions are percentages so the sky looks the same at every width. */
const STARS = [
  "radial-gradient(1.2px 1.2px at 8% 14%, #fff 50%, transparent 51%)",
  "radial-gradient(1px 1px at 21% 6%, #bfdbfe 50%, transparent 51%)",
  "radial-gradient(1.4px 1.4px at 33% 22%, #fff 50%, transparent 51%)",
  "radial-gradient(1px 1px at 67% 9%, #fff 50%, transparent 51%)",
  "radial-gradient(1.3px 1.3px at 79% 19%, #bfdbfe 50%, transparent 51%)",
  "radial-gradient(1px 1px at 92% 8%, #fff 50%, transparent 51%)",
  "radial-gradient(1px 1px at 88% 30%, #fff 50%, transparent 51%)",
  "radial-gradient(1px 1px at 4% 34%, #bfdbfe 50%, transparent 51%)",
].join(",");

/** "24:00" → "12 midnight", "23:30" → "11:30 PM"; null when the setting is missing or not a time. */
function closingLabel(close: string | undefined): string | null {
  if (!close || !/^\d{1,2}:\d{2}$/.test(close)) return null;
  const [h, m] = close.split(":").map(Number);
  if (h > 24 || m > 59) return null;
  return h % 24 === 0 && m === 0 ? "12 midnight" : hourLabel(close);
}
