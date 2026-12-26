import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Bell, Bike, Banknote, ClipboardList, Eye, KeyRound, Languages, LogIn, MapPin, MapPinned, Navigation, PackageX, PhoneCall, Play, ShieldCheck, Smartphone, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/ui/misc";
import { RiderFaq } from "@/components/rider-public/rider-faq";
import { RIDER_LANDING_FAQS, faqNode } from "@/components/rider-public/rider-faqs";
import { telHref } from "@/components/rider-public/rider-legal-page";
import { RIDER_PUBLIC, RiderLinksRow } from "@/components/rider-public/rider-links";
import { RiderTopBar } from "@/components/rider-public/rider-top-bar";
import { jsonLdHtml } from "@/lib/seo-schema";
import { site } from "@/config/site";

const title = `MD Rider: the ${site.name} delivery partner app`;
const description = `MD Rider is the app for ${site.name} delivery partners in ${site.city}: receive delivery requests, see your earning before you accept, follow the map to the customer, hand over with the customer's OTP and track your earnings.`;

export const metadata: Metadata = {
  title: { absolute: `${title} | ${site.seoName}` },
  description,
  alternates: { canonical: RIDER_PUBLIC.landing },
  openGraph: { type: "website", siteName: site.seoName, locale: "en_IN", title, description, url: RIDER_PUBLIC.landing },
};
export const revalidate = 3600;

/** The tagline on the rider sign-in screen (`StaffLogin portal="rider"`). */
const TAGLINE = "Deliver orders. Earn more. Grow with Merta Deal.";

const BENEFITS: { Icon: LucideIcon; t: string; s: string }[] = [
  { Icon: Eye, t: "Your earning, before you accept", s: "Every request shows what you earn for it. The amount on the request you accept is the amount recorded." },
  { Icon: Bike, t: "You choose when to go online", s: "Requests come only while your Online switch is on. Switch it off when you are done." },
  { Icon: MapPinned, t: `Short trips inside ${site.city}`, s: `From ${site.name}'s pickup point to homes nearby.` },
  { Icon: Wallet, t: "Earnings and payouts you can see", s: `Each completed delivery and each payout ${site.name} makes to you is listed in the Earnings tab.` },
  { Icon: Languages, t: "English and Hindi", s: "Use the whole app in the language you prefer." },
  { Icon: ShieldCheck, t: "Location only while you work", s: "The app reads your location only while you are online or on a delivery and the app is open. Never in the background." },
];

const STEPS: { Icon: LucideIcon; t: string; s: string }[] = [
  { Icon: ClipboardList, t: "Send your details", s: "Name, mobile, email, vehicle and driving licence (not needed for a bicycle). There is no account to create." },
  { Icon: PhoneCall, t: "We call you", s: `${site.name} checks your details with you on the phone.` },
  { Icon: KeyRound, t: "You get your sign-in", s: "We create your delivery partner sign-in (your email and a password) and share it with you privately." },
  { Icon: LogIn, t: "Sign in and start", s: "Open MD Rider, sign in, allow location and go online. Delivery requests reach you while you are online." },
];

const FEATURES: { Icon: LucideIcon; t: string; s: string }[] = [
  { Icon: Bell, t: "Delivery requests", s: "Pickup, delivery area, items, cash to collect, your earning and the time left to answer. Accept or decline." },
  { Icon: Navigation, t: "Map and Navigate", s: "See the customer's pin and your own position on the map, and tap Navigate for directions." },
  { Icon: KeyRound, t: "Handover with OTP", s: "The customer gives you their delivery OTP. The order is completed only with it." },
  { Icon: Banknote, t: "Cash or UPI at the door", s: `For cash on delivery, take cash or show ${site.name}'s UPI QR code. The app tells you when an order is already paid.` },
  { Icon: Wallet, t: "Earnings and cash", s: "Today, this week, this month and lifetime, plus the cash you still have to hand over." },
  { Icon: PackageX, t: "When a delivery cannot be done", s: "Report the reason in the app. The order is handed back or returned to the pickup point." },
];

const SHOTS: { src: string; alt: string; caption: string }[] = [
  { src: "/rider-app/delivery-request.webp", alt: "MD Rider delivery request screen with the earning, distances, pickup and delivery area, and Accept and Decline buttons", caption: "A delivery request, with the earning shown first" },
  { src: "/rider-app/go-to-customer.webp", alt: "MD Rider delivery screen with a map, the customer's address, Navigate and Call buttons", caption: "The way to the customer, with Navigate and Call" },
  { src: "/rider-app/send-otp.webp", alt: "MD Rider handover screen with the amount to collect, Cash received and UPI received, and a Send OTP button", caption: "Collect the payment, then complete with the OTP" },
  { src: "/rider-app/earnings.webp", alt: "MD Rider Earnings tab with earnings for today, this week, this month and lifetime, and cash collected", caption: "Earnings and the cash you collected" },
];

function Tile({ Icon, t, s }: { Icon: LucideIcon; t: string; s: string }) {
  return (
    <li className="rounded-lg border border-line bg-card p-4 shadow-card">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden><Icon className="h-5 w-5" /></span>
      <h3 className="mt-3 font-semibold text-ink">{t}</h3>
      <p className="mt-1 text-sm leading-relaxed text-ink-2">{s}</p>
    </li>
  );
}

/** Soft rings in the hero corner (the same mark the rider sign-in screen draws). */
function HeroRings() {
  return (
    <svg className="pointer-events-none absolute -right-16 -top-10 h-64 w-64 text-white/10" viewBox="0 0 200 200" fill="none" aria-hidden>
      {[30, 55, 80, 105, 130].map((r) => <circle key={r} cx="100" cy="100" r={r} stroke="currentColor" strokeWidth="1.5" />)}
      <circle cx="100" cy="100" r="12" fill="currentColor" />
    </svg>
  );
}

/**
 * Public page about the MD Rider app (the website Google Play shows for it). Static: it reads nothing
 * about the visitor and nothing from the database. It states no pay figure: rates are settings, shown on
 * the Apply page and on every request. The Google Play button exists only once `site.riderPlayStoreUrl`
 * holds the real address.
 */
export default function DeliveryPartnerPage() {
  const play = site.riderPlayStoreUrl.trim();
  const url = `${site.url}${RIDER_PUBLIC.landing}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": `${url}#page`, url, name: title, description, inLanguage: "en-IN" },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${site.url}/` }, { "@type": "ListItem", position: 2, name: "MD Rider", item: url }] },
      faqNode(url, RIDER_LANDING_FAQS),
    ],
  };
  const onDark = "h-12 rounded-xl px-6 text-base";

  return (
    <div className="theme-rider px-4 pb-10 pt-2 sm:px-0">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <RiderTopBar title="MD Rider" back="/" />

      <section className="relative mt-3 overflow-hidden rounded-[24px] bg-brand-700 text-white" aria-labelledby="hero-h">
        <HeroRings />
        <div className="relative grid items-end gap-6 px-5 pt-7 sm:px-8 sm:pt-9 md:grid-cols-[minmax(0,1fr)_260px] md:gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="md:pb-9">
            <span className="flex h-14 w-14 items-center justify-center rounded-[20px] bg-white shadow-lg shadow-black/10"><LogoMark size={38} /></span>
            <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white ring-1 ring-inset ring-white/25"><Bike className="h-3.5 w-3.5" aria-hidden /> Delivery partner app · {site.city}</p>
            <h1 id="hero-h" className="mt-3 font-display text-[34px] font-extrabold leading-[1.1] sm:text-[42px]">MD Rider</h1>
            <p className="mt-2 font-display text-lg font-bold leading-snug text-white sm:text-xl">{TAGLINE}</p>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/90">The app {site.name} delivery partners use to receive delivery requests, reach the customer, hand over with the customer&rsquo;s OTP and keep track of what they earn.</p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
              <Button href={RIDER_PUBLIC.apply} size="lg" className={`${onDark} bg-white text-brand-700 hover:bg-brand-50`}><ClipboardList className="h-5 w-5" aria-hidden /> Apply to deliver</Button>
              <Button href={RIDER_PUBLIC.signIn} size="lg" className={`${onDark} bg-white/10 text-white ring-1 ring-inset ring-white/40 hover:bg-white/20`}><LogIn className="h-5 w-5" aria-hidden /> Rider sign in</Button>
              {play ? (
                <a href={play} target="_blank" rel="noopener noreferrer" className={`tap inline-flex items-center justify-center gap-2 font-semibold ${onDark} bg-ink text-white hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}>
                  <Play className="h-5 w-5" aria-hidden /> Get it on Google Play
                </a>
              ) : null}
            </div>
            <p className="mt-4 text-[13px] text-white/80">Only delivery partners approved by {site.name} can sign in.</p>
          </div>
          {/* Phones show the top of the screen only; the hero's own edge crops the rest. */}
          <div className="mx-auto w-[230px] max-md:max-h-[290px] md:mx-0 md:w-full md:translate-y-6">
            <div className="overflow-hidden rounded-t-[28px] border-[6px] border-b-0 border-white/90 bg-white shadow-2xl shadow-black/30">
              <Image src="/rider-app/go-to-customer.webp" alt="MD Rider on a delivery: a map with the rider and the customer, the address, and Navigate, Call and I have arrived buttons" width={540} height={960} unoptimized priority className="block h-auto w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="mt-8" aria-labelledby="what-h">
        <h2 id="what-h" className="font-display text-xl font-bold text-ink">What MD Rider is</h2>
        <div className="mt-2 max-w-3xl space-y-2 text-[15px] leading-relaxed text-ink-2">
          <p>{site.name} is a kirana and home delivery service in {site.city}, {site.state}. When a customer&rsquo;s order is packed, MD Rider offers it to delivery partners who are online. The partner who accepts collects it from {site.name}&rsquo;s pickup point and takes it to the customer.</p>
          <p>The app shows each step in plain words: collect the order, go to the customer, collect the payment if there is one, and complete the delivery with the customer&rsquo;s OTP.</p>
        </div>
      </section>

      <section className="mt-8" aria-labelledby="benefits-h">
        <h2 id="benefits-h" className="font-display text-xl font-bold text-ink">Why deliver with {site.name}</h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{BENEFITS.map((b) => <Tile key={b.t} {...b} />)}</ul>
      </section>

      <section className="mt-8" aria-labelledby="start-h">
        <h2 id="start-h" className="font-display text-xl font-bold text-ink">How to get started</h2>
        <ol className="mt-3 grid gap-3 sm:grid-cols-2">
          {STEPS.map(({ Icon, t, s }, i) => (
            <li key={t} className="flex gap-3 rounded-lg border border-line bg-card p-4 shadow-card">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white" aria-hidden>{i + 1}</span>
              <div className="min-w-0">
                <h3 className="flex items-center gap-1.5 font-semibold text-ink"><Icon className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />{t}</h3>
                <p className="mt-0.5 text-sm leading-relaxed text-ink-2">{s}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button href={RIDER_PUBLIC.apply} size="lg"><ClipboardList className="h-5 w-5" aria-hidden /> Apply to deliver</Button>
          <Button href={RIDER_PUBLIC.signIn} size="lg" variant="outline"><LogIn className="h-5 w-5" aria-hidden /> Rider sign in</Button>
        </div>
      </section>

      <section className="mt-8" aria-labelledby="features-h">
        <h2 id="features-h" className="font-display text-xl font-bold text-ink">What the app does</h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{FEATURES.map((f) => <Tile key={f.t} {...f} />)}</ul>
      </section>

      <section className="mt-8" aria-labelledby="screens-h">
        <h2 id="screens-h" className="font-display text-xl font-bold text-ink">Screens from the app</h2>
        <p className="mt-1 max-w-3xl text-sm text-ink-3">These are the app&rsquo;s own screens with sample orders, names and amounts, not real customers or real pay. The map in these pictures is a preview map; the live app draws Google&rsquo;s map.</p>
        <ul className="-mx-4 mt-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 sm:pb-0" aria-label="MD Rider screenshots">
          {SHOTS.map((s) => (
            <li key={s.src} className="w-[62%] max-w-[250px] shrink-0 snap-center sm:w-auto sm:max-w-none">
              <figure>
                <div className="overflow-hidden rounded-[22px] border border-line-2 bg-card shadow-card">
                  <Image src={s.src} alt={s.alt} width={540} height={960} unoptimized loading="lazy" className="block h-auto w-full" />
                </div>
                <figcaption className="mt-2 text-center text-[13px] font-medium leading-snug text-ink-2">{s.caption}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8 rounded-lg border border-line bg-card p-4 shadow-card sm:p-5" aria-labelledby="need-h">
        <h2 id="need-h" className="font-display text-lg font-bold text-ink">What you need</h2>
        <ul className="mt-3 space-y-2 text-[15px] text-ink-2">
          <li className="flex gap-2.5"><Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden />A smartphone with internet and location (GPS) turned on while you deliver.</li>
          <li className="flex gap-2.5"><Bike className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden />A bicycle, bike or scooter. Motor vehicles need a valid driving licence.</li>
          <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden />The last 4 digits of your Aadhaar and an emergency contact number.</li>
          <li className="flex gap-2.5"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden />You should be in or near {site.city}: all deliveries are local.</li>
        </ul>
      </section>

      <RiderFaq items={RIDER_LANDING_FAQS} className="mt-8 max-w-3xl" />

      <section className="mt-8 rounded-[24px] bg-brand-50 p-5 ring-1 ring-inset ring-brand-100 sm:p-7" aria-labelledby="cta-h">
        <h2 id="cta-h" className="font-display text-xl font-bold text-ink">Ready to deliver in {site.city}?</h2>
        <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-ink-2">Send your details and we will call you. Already a delivery partner? Sign in with the email and password {site.name} gave you.</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button href={RIDER_PUBLIC.apply} size="lg"><ClipboardList className="h-5 w-5" aria-hidden /> Apply to deliver</Button>
          <Button href={RIDER_PUBLIC.signIn} size="lg" variant="outline"><LogIn className="h-5 w-5" aria-hidden /> Rider sign in</Button>
        </div>
        <p className="mt-4 text-sm text-ink-3">Questions? Call <a href={telHref} className="font-semibold text-brand-700 underline underline-offset-2">{site.supportPhone}</a> or write to <a href={`mailto:${site.supportEmail}`} className="font-semibold text-brand-700 underline underline-offset-2">{site.supportEmail}</a>.</p>
      </section>

      <section className="mt-8" aria-labelledby="info-h">
        <h2 id="info-h" className="font-display text-lg font-bold text-ink">Policies and help</h2>
        <p className="mt-1 text-sm text-ink-3">Read how MD Rider handles your data, the terms for delivering, where to get help and how to delete your account. See also <Link href="/about" className="font-semibold text-brand-700 underline-offset-2 hover:underline">about {site.name}</Link>.</p>
        <RiderLinksRow className="mt-3 max-w-3xl" />
      </section>
    </div>
  );
}
