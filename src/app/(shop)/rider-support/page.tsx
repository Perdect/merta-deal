import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, KeyRound, LifeBuoy, LogIn, Mail, MapPin, MessageCircle, PackageX, Phone, ShieldCheck, Trash2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RiderFaq } from "@/components/rider-public/rider-faq";
import { RIDER_SUPPORT_FAQS, faqNode } from "@/components/rider-public/rider-faqs";
import { mailHref, telHref } from "@/components/rider-public/rider-legal-page";
import { RIDER_PUBLIC, RiderLinksRow } from "@/components/rider-public/rider-links";
import { RiderTopBar } from "@/components/rider-public/rider-top-bar";
import { getPublicSettings } from "@/lib/data/catalog";
import { jsonLdHtml } from "@/lib/seo-schema";
import { waDigits, waHref } from "@/lib/service-requests";
import { site } from "@/config/site";

const title = "MD Rider Help and Support";
const description = `Help for ${site.name} delivery partners using MD Rider: sign-in and password, location and GPS, delivery problems, OTP, cash, earnings and payouts, account deletion, and how to contact us.`;

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: RIDER_PUBLIC.support },
  openGraph: { type: "website", siteName: site.seoName, locale: "en_IN", title, description, url: RIDER_PUBLIC.support },
};
export const revalidate = 3600;

const link = "font-semibold text-brand-700 underline-offset-2 hover:underline";

function Topic({ id, Icon, title, children }: { id: string; Icon: LucideIcon; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 rounded-lg border border-line bg-card p-4 shadow-card sm:p-5">
      <h2 id={`${id}-h`} className="flex items-center gap-2.5 font-display text-lg font-bold text-ink">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden><Icon className="h-5 w-5" /></span>
        {title}
      </h2>
      <div className="mt-3 space-y-2 text-[15px] leading-relaxed text-ink-2 [&_li]:mt-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">{children}</div>
    </section>
  );
}

/** What the app says about location or the map, in the app's own words, and what to do about it. */
const GPS_STATES: { says: string; todo: string }[] = [
  { says: "Location is blocked", todo: "Allow location for MD Rider in your phone's settings, then tap Go online again." },
  { says: "Finding your location…", todo: "Wait a few seconds. If it does not change, step outside to open sky and tap Go online again." },
  { says: "No location signal", todo: "Turn on location (GPS) on the phone and move to an open area." },
  { says: "Location is old", todo: "Keep the app open on the screen. It reads your location only while it is open." },
  { says: "Location … not reaching Merta Deal", todo: "Your internet is weak or off. Check mobile data; the app sends your location again by itself." },
  { says: "This phone has no GPS", todo: "You cannot go online from this phone or browser. Use a phone with location." },
  { says: "The map could not load, or Map is not set up", todo: "The written address on the screen is correct. Use it, or tap Open in maps app." },
  { says: "This address has no map pin", todo: "Use the written address and call the customer if you cannot find the place." },
];

/**
 * Help for delivery partners, open to anyone: no sign-in and no app needed (Google Play's support link).
 * It repeats what the rider app itself says and does; the contacts come from the site config, and WhatsApp
 * is offered only when the shop's public settings hold a number.
 */
export default async function RiderSupportPage() {
  const settings = await getPublicSettings();
  const whatsapp = waDigits(settings.support_whatsapp);
  const url = `${site.url}${RIDER_PUBLIC.support}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": `${url}#page`, url, name: title, description, inLanguage: "en-IN" },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${site.url}/` }, { "@type": "ListItem", position: 2, name: "MD Rider", item: `${site.url}${RIDER_PUBLIC.landing}` }, { "@type": "ListItem", position: 3, name: "Help and support", item: url }] },
      faqNode(url, RIDER_SUPPORT_FAQS),
    ],
  };

  return (
    <div className="theme-rider px-4 pb-10 pt-2 sm:px-0">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <RiderTopBar title="MD Rider help" back={RIDER_PUBLIC.landing} />
      <nav aria-label="Breadcrumb" className="text-xs text-ink-3 max-lg:hidden">
        <Link href="/" className="tap hover:text-brand-700">Home</Link> / <Link href={RIDER_PUBLIC.landing} className="tap hover:text-brand-700">MD Rider</Link> / <span className="text-ink">Help and support</span>
      </nav>

      <header className="mt-3 max-lg:mt-1">
        <h1 className="font-display text-2xl font-extrabold leading-tight text-ink">{title}</h1>
        <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-ink-2">For {site.name} delivery partners. You do not need to sign in or have the app to read this page or to contact us.</p>
      </header>

      <div className="mt-5 max-w-3xl space-y-4">
        <section id="contact" aria-labelledby="contact-h" className="scroll-mt-24 rounded-lg border border-brand-100 bg-brand-50 p-4 sm:p-5">
          <h2 id="contact-h" className="flex items-center gap-2.5 font-display text-lg font-bold text-ink">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card text-brand-700" aria-hidden><LifeBuoy className="h-5 w-5" /></span>
            Contact {site.name}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-2">During a delivery, calling is fastest. For anything else, write to us and tell us your name, the mobile number or email you deliver with, and the order number if there is one.</p>
          <div className="mt-4 grid gap-2 sm:flex sm:flex-wrap">
            <Button href={telHref} size="lg"><Phone className="h-5 w-5" aria-hidden /> Call {site.supportPhone}</Button>
            {whatsapp ? <Button href={waHref(whatsapp, `Hello ${site.name}, I am a delivery partner and need help with MD Rider.`)} size="lg" variant="outline"><MessageCircle className="h-5 w-5" aria-hidden /> WhatsApp</Button> : null}
            <Button href={mailHref("MD Rider help")} size="lg" variant="outline"><Mail className="h-5 w-5" aria-hidden /> {site.supportEmail}</Button>
          </div>
          <p className="mt-3 text-sm text-ink-3">{site.name}, {site.city}, {site.state}, India</p>
        </section>

        <Topic id="sign-in" Icon={LogIn} title="Sign-in and password">
          <p>You sign in at <Link href={RIDER_PUBLIC.signIn} className={link}>Rider sign in</Link> with the email address and password {site.name} created for you. There is no sign-up in the app. To join, use the <Link href={RIDER_PUBLIC.apply} className={link}>Apply page</Link>.</p>
          <ul>
            <li><b>Forgot your password:</b> on the sign-in page tap &ldquo;Forgot your password?&rdquo;, enter your email and tap &ldquo;Email me a reset link&rdquo;. Open the link in the email and choose a new password.</li>
            <li><b>No access to that email:</b> call <a href={telHref} className={link}>{site.supportPhone}</a> and an admin resets it for you.</li>
            <li><b>&ldquo;That account isn&rsquo;t a {site.name} delivery partner&rdquo;:</b> you are signed in with another account. Use the email {site.name} gave you. The shop&rsquo;s mobile number and OTP sign-in is a separate customer account.</li>
            <li><b>Your account is paused:</b> call {site.name}; we can tell you why.</li>
          </ul>
        </Topic>

        <Topic id="location" Icon={MapPin} title="GPS and location">
          <p>MD Rider reads your location only while you are online or on a delivery, and only while the app is open on your screen. You must allow location to go online. Keep the app open while you deliver.</p>
          <div className="overflow-hidden rounded-lg border border-line">
            <dl className="divide-y divide-line">
              {GPS_STATES.map((s) => (
                <div key={s.says} className="grid gap-1 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4">
                  <dt className="font-semibold text-ink">&ldquo;{s.says}&rdquo;</dt>
                  <dd className="text-ink-2">{s.todo}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p>On Android you find the permission under Settings, Apps, MD Rider, Permissions, Location. Choose &ldquo;Allow only while using the app&rdquo;.</p>
        </Topic>

        <Topic id="delivery" Icon={PackageX} title="Delivery problems">
          <ul>
            <li><b>Customer not answering:</b> call the customer with the Call button on the delivery screen. If you still cannot reach them, open &ldquo;Can&rsquo;t complete this delivery?&rdquo; and choose &ldquo;Customer not reachable&rdquo;.</li>
            <li><b>Address wrong or not found:</b> call the customer first. If the place cannot be found, report &ldquo;Address wrong or not found&rdquo;.</li>
            <li><b>Customer refused the order, vehicle breakdown or an emergency:</b> report it the same way with the matching reason.</li>
            <li><b>Before you collected the order:</b> reporting hands it back and it is offered to another rider.</li>
            <li><b>After you collected the order:</b> bring it back to the pickup point and do not collect any money for that attempt.</li>
            <li><b>The order disappeared from your screen:</b> it was cancelled or given to another rider, and the app says so. If you already have the items, return them to the pickup point.</li>
            <li><b>You cannot go offline or sign out:</b> you hold a delivery. Complete it or hand it back first.</li>
          </ul>
        </Topic>

        <Topic id="otp" Icon={KeyRound} title="OTP problems">
          <ul>
            <li>After the payment tick, tap <b>Send OTP</b>. The OTP is sent to the customer. You never see it; the customer reads it to you.</li>
            <li><b>Customer did not get it:</b> tap &ldquo;Customer didn&rsquo;t get the code&rdquo; and resend. The customer can also open the order in {site.name} and tap &ldquo;Show OTP here&rdquo;.</li>
            <li><b>&ldquo;Incorrect OTP&rdquo;:</b> ask the customer to read it again. The app shows how many tries are left.</li>
            <li><b>&ldquo;This OTP has expired&rdquo;:</b> send a new one. The earlier OTP no longer works.</li>
            <li><b>&ldquo;Too many wrong OTPs&rdquo;:</b> stay with the customer and call <a href={telHref} className={link}>{site.supportPhone}</a>. Only {site.name} staff can complete that delivery.</li>
          </ul>
        </Topic>

        <Topic id="payments" Icon={Banknote} title="Payments, cash and payouts">
          <ul>
            <li><b>Cash on delivery:</b> collect the amount shown, in cash or by UPI to the QR code in the app (&ldquo;Show UPI QR to the customer&rdquo;), then tick &ldquo;Cash received&rdquo; or &ldquo;UPI received&rdquo;.</li>
            <li><b>Paid online:</b> collect nothing.</li>
            <li><b>&ldquo;Online payment not confirmed&rdquo;, &ldquo;failed&rdquo; or &ldquo;refunded&rdquo;:</b> do not collect cash and do not hand over the order. Tap Check again or call {site.name}.</li>
            <li><b>Cash you hold:</b> it belongs to {site.name}. Hand it over as agreed. Staff record each hand-over, and the home screen shows &ldquo;Cash to hand over&rdquo;.</li>
            <li><b>Earnings:</b> the Earnings tab lists each completed delivery. &ldquo;To be paid&rdquo; is waiting for a payout, &ldquo;Processing&rdquo; is in a payout being sent, &ldquo;Paid&rdquo; appears after {site.name} marks the payout paid.</li>
            <li><b>Something looks wrong:</b> write to <a href={mailHref("MD Rider earnings")} className={link}>{site.supportEmail}</a> or call, with the order number and the amount you expected.</li>
          </ul>
        </Topic>

        <Topic id="delete" Icon={Trash2} title="Account deletion">
          <p>To stop being a delivery partner and have your personal details removed, use the <Link href={RIDER_PUBLIC.deleteAccount} className={link}>Delete account page</Link>. It works without the app and without signing in. First finish or hand back any delivery and hand over any cash you hold.</p>
        </Topic>

        <Topic id="privacy" Icon={ShieldCheck} title="Your data and permissions">
          <p>The <Link href={RIDER_PUBLIC.privacy} className={link}>MD Rider Privacy Policy</Link> explains what the app collects, when it reads your location and how to turn permissions off. The <Link href={RIDER_PUBLIC.terms} className={link}>Terms and Conditions</Link> explain the rules for delivering.</p>
        </Topic>

        <RiderFaq items={RIDER_SUPPORT_FAQS} className="pt-2" />
      </div>

      <RiderLinksRow current={RIDER_PUBLIC.support} className="mt-8 max-w-3xl" />
    </div>
  );
}
