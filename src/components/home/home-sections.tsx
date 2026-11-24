import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { HomeSection } from "@/lib/data/home";
import { ProductGrid } from "@/components/shop/product-card";

/** One titled product section; "See all" only where there is a category listing behind it. */
export function ProductSection({ section, first }: { section: HomeSection; first?: boolean }) {
  return (
    <section id={section.key} aria-labelledby={`${section.key}-title`} className="scroll-mt-32">
      <div className="mb-2.5 flex items-baseline justify-between gap-3 px-4 sm:px-0">
        <h2 id={`${section.key}-title`} className="reveal font-display text-lg font-bold text-ink">{section.title}</h2>
        {section.href ? (
          <Link href={section.href} className="tap inline-flex items-center gap-0.5 text-sm font-semibold text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600">
            See all<ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden />
          </Link>
        ) : null}
      </div>
      <ProductGrid products={section.products} priorityCount={first ? 2 : 0} className="px-4 sm:px-0" />
    </section>
  );
}

/* Service strip icons: custom outline SVGs (24px grid, 1.8 stroke) whose small parts move.
   motion-safe only; the global reduced-motion rule stops them for users who ask. */
const svgProps = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, className: "h-6 w-6 overflow-visible" };
const box = "[transform-box:fill-box] [transform-origin:center]";

function DeliveryIcon() {
  return (
    <svg {...svgProps}>
      {/* speed lines streaming behind the truck */}
      <g strokeWidth={1.6} strokeDasharray="3 5" className="motion-safe:animate-[svc-road_0.9s_linear_infinite]">
        <path d="M-3 9h4" /><path d="M-4 12.5h5" /><path d="M-2 16h3" />
      </g>
      <g className={`${box} motion-safe:animate-[svc-bob_1.2s_ease-in-out_infinite]`}>
        <path d="M3 6.5h10.5v9H3z" />
        <path d="M13.5 9.5h3.6l2.9 3.2v2.8h-6.5" />
        <circle cx="7" cy="17.5" r="1.9" />
        <circle cx="16.5" cy="17.5" r="1.9" />
      </g>
    </svg>
  );
}

function PaymentIcon() {
  return (
    <svg {...svgProps}>
      <rect x="2.5" y="6" width="14" height="10" rx="2" />
      <circle cx="9.5" cy="11" r="1.8" />
      <path d="M5 8.5v0M14 13.5v0" strokeWidth={2.2} />
      {/* ₹ coin that flips every few seconds */}
      <g className={`${box} motion-safe:animate-[svc-flip_3.2s_ease-in-out_infinite]`}>
        <circle cx="17.5" cy="15.5" r="4.6" fill="var(--color-card)" />
        <path d="M15.6 13.4h3.8M15.6 15h3.8M16.2 13.4c2.6 0 2.6 3.2 0 3.2h-.6l2.6 2.4" strokeWidth={1.4} />
      </g>
    </svg>
  );
}

function OtpIcon() {
  return (
    <svg {...svgProps}>
      {/* soft ring pulse behind the shield */}
      <path d="M12 2.8 19 5.6v5.6c0 4.4-3 8-7 9.8-4-1.8-7-5.4-7-9.8V5.6z" strokeWidth={1.2} opacity={0} className={`${box} motion-safe:animate-[svc-ring_3.6s_ease-out_infinite]`} />
      <path d="M12 2.8 19 5.6v5.6c0 4.4-3 8-7 9.8-4-1.8-7-5.4-7-9.8V5.6z" />
      {/* tick draws itself, then rests */}
      <path d="m8.6 11.9 2.4 2.4 4.4-4.6" strokeDasharray="14" className="motion-safe:animate-[svc-check_3.6s_ease-out_infinite]" />
    </svg>
  );
}

/** Small service strip: what actually happens on every order. */
export function ServiceStrip({ etaLabel }: { etaLabel: string }) {
  const items = [
    { Icon: DeliveryIcon, t: <><span className="whitespace-nowrap">{etaLabel}</span> delivery target</>, key: "delivery", s: null as string | null, tile: "bg-fresh-50 text-fresh" },
    { Icon: PaymentIcon, t: "Cash or UPI", key: "pay", s: "Pay on delivery", tile: "bg-saffron-50 text-saffron-700" },
    { Icon: OtpIcon, t: "OTP handover", key: "otp", s: "Safe delivery", tile: "bg-[#e7f3f4] text-[#0f6f78]" },
  ];
  return (
    <section aria-label="How delivery works" className="mx-4 grid grid-cols-3 divide-x divide-line rounded-[14px] border border-line bg-card py-3 sm:mx-0">
      {items.map(({ Icon, t, key, s, tile }) => (
        <div key={key} className="group flex flex-col items-center gap-1.5 px-1.5 text-center sm:flex-row sm:justify-center sm:gap-3 sm:text-left">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:-translate-y-0.5 motion-reduce:transform-none ${tile}`}><Icon /></span>
          <span><span className="block text-xs font-bold text-ink sm:text-sm">{t}</span>{s ? <span className="block text-[10.5px] text-ink-3 sm:text-xs">{s}</span> : null}</span>
        </div>
      ))}
    </section>
  );
}
