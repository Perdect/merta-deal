import type { Metadata } from "next";
import Link from "next/link";
import { RiderLegalPage, mailHref, telHref } from "@/components/rider-public/rider-legal-page";
import { RIDER_PUBLIC } from "@/components/rider-public/rider-links";
import { site } from "@/config/site";

const title = "MD Rider Terms and Conditions";
const description = `Terms for delivery partners using MD Rider, the ${site.name} delivery app in ${site.city}: joining, accepting orders, delivery OTP, cash and UPI collection, earnings, failed deliveries and account suspension.`;

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: RIDER_PUBLIC.terms },
  openGraph: { type: "article", siteName: site.seoName, locale: "en_IN", title, description, url: RIDER_PUBLIC.terms },
};
export const revalidate = 3600;

/**
 * Terms for delivery partners. They describe how the rider app works and the conduct it relies on. They
 * deliberately state no pay rate, payout date, penalty, notice period or working status: none of those
 * is decided in the code, and each is the owner's call (see the report that came with this page).
 */
export default function RiderTermsPage() {
  return (
    <RiderLegalPage title={title} barTitle="Terms and Conditions" current={RIDER_PUBLIC.terms} effective="26 December 2026" updated="26 December 2026"
      intro={<>These terms apply when you use <b>MD Rider</b>, the delivery partner app of {site.name}, to deliver orders in {site.city}, {site.state}. By signing in to MD Rider you agree to them. Please also read the <Link href={RIDER_PUBLIC.privacy}>MD Rider Privacy Policy</Link>. These terms cover how you use the app. Your pay rates and any other arrangement for working with {site.name} are agreed between you and {site.name}.</>}>
      <section>
        <h2>1. Who can join, and registration</h2>
        <ul>
          <li>MD Rider is only for delivery partners approved by {site.name}. You must be 18 or older.</li>
          <li>To join, send your details on the <Link href={RIDER_PUBLIC.apply}>Apply page</Link>. Our team calls you to check them and then creates your sign-in (your email address and a password). An application does not by itself make you a delivery partner.</li>
          <li>Give true and complete details, and tell us when they change. You can update your vehicle and document details in the app&rsquo;s Profile tab.</li>
          <li>You need a smartphone with internet and location (GPS), and a bicycle, bike or scooter. To ride a motor vehicle you must hold a valid driving licence and follow the traffic laws.</li>
        </ul>
      </section>

      <section>
        <h2>2. Your account</h2>
        <ul>
          <li>Your sign-in is for you alone. Do not share your password or let anyone else deliver with your account.</li>
          <li>You are responsible for what is done in the app with your sign-in. If you think someone else knows your password, change it with &ldquo;Forgot your password?&rdquo; on the sign-in page and tell us.</li>
          <li>One delivery partner account per person.</li>
        </ul>
      </section>

      <section>
        <h2>3. Accepting orders and delivering them</h2>
        <ul>
          <li>You receive delivery requests only while you are online. You choose when to go online.</li>
          <li>Each request shows the pickup, the delivery area, the items, the cash to collect and your earning, with a time limit to answer. You choose whether to accept or decline it. A request may be offered to more than one rider; the first to accept gets it.</li>
          <li>When you accept, the delivery is yours to complete: collect the order from {site.name}&rsquo;s pickup point, check it is the right order, take it straight to the customer and hand it over as described in sections 7 and 8.</li>
          <li>Handle the order with care. Do not open, change or use the items.</li>
          <li>You cannot go offline while you hold a delivery. You can choose &ldquo;Go offline after current deliveries&rdquo; and no new request will come. {site.name} sets how many orders you may hold at one time.</li>
          <li>Keep the app open and your phone reachable during a delivery. If the app has not heard from your phone for some minutes while you hold an order, our staff are told and may call you. If you sign out while holding an order, our staff are told and the delivery stays assigned to you.</li>
          <li>Be polite to customers and to {site.name} staff.</li>
        </ul>
      </section>

      <section>
        <h2>4. Customer privacy and confidentiality</h2>
        <ul>
          <li>After you accept a delivery the app shows you the customer&rsquo;s name, address, phone number and order. Use them only to complete that delivery.</li>
          <li>Do not save, copy, photograph or share customer details, and do not contact a customer for any other reason, during or after the delivery.</li>
          <li>Do not share screenshots of orders, or what a customer ordered, with anyone outside {site.name}.</li>
        </ul>
      </section>

      <section>
        <h2>5. Location tracking</h2>
        <ul>
          <li>The app reads your phone&rsquo;s precise location while you are online or on a delivery and the app is open on your screen. It does not read your location when you are offline, when the app is closed or when it is in the background.</li>
          <li>Your location is used to offer you nearby orders and to show the customer and our staff where the order is.</li>
          <li>You must allow location to go online. Do not use any app or setting that sends a false location.</li>
        </ul>
        <p>The <Link href={RIDER_PUBLIC.privacy}>Privacy Policy</Link> explains this in full.</p>
      </section>

      <section>
        <h2>6. Cash collection and online payments</h2>
        <ul>
          <li>The app tells you for each order whether there is anything to collect. For an order shown as paid online, collect nothing.</li>
          <li>For a cash on delivery order, collect exactly the amount shown, in cash or by UPI to {site.name}&rsquo;s QR code shown in the app. Tick &ldquo;Cash received&rdquo; or &ldquo;UPI received&rdquo; only after you have really received the cash or seen the UPI payment succeed on the customer&rsquo;s phone. A UPI payment is checked by our staff afterwards.</li>
          <li>If the app says an online payment is not confirmed, has failed or was refunded, do not collect cash and do not hand over the order. Call {site.name}.</li>
          <li>Cash you collect belongs to {site.name}. Hand it over as agreed with {site.name}. Our staff record each hand-over, and the app shows the cash you still have to hand over.</li>
        </ul>
      </section>

      <section>
        <h2>7. Delivery OTP</h2>
        <ul>
          <li>A delivery is completed only with the customer&rsquo;s delivery OTP. When you tap Send OTP, the code is sent to the customer; the customer can also see it on their own order screen. You never see the code yourself.</li>
          <li>Hand over the items, ask the customer for the OTP and enter it. Never guess a code, and never ask for it before you are with the customer and have the order with you.</li>
          <li>After too many wrong codes the order is locked. Only {site.name} staff can complete a delivery without the OTP, and they record the reason.</li>
        </ul>
      </section>

      <section>
        <h2>8. Delivery photo</h2>
        <ul>
          <li>{site.name} may require a photo of the delivered order before a delivery can be completed. When the app asks, take one clear photo of the bag at the door.</li>
          <li>Do not photograph people&rsquo;s faces, ID cards or the inside of a home.</li>
          <li>If you cannot take the photo, call {site.name}. Only our staff can allow a delivery without one.</li>
        </ul>
      </section>

      <section>
        <h2>9. Earnings and payouts</h2>
        <ul>
          <li>Every request shows your earning for that delivery before you accept it. The amount is fixed when you accept. Rates are set by {site.name} and can change for later requests; a change does not alter a delivery you have already accepted.</li>
          <li>The earning is added to your Earnings tab when the delivery is completed with the customer&rsquo;s OTP, or confirmed by our staff.</li>
          <li>{site.name} pays your earnings in payouts and records each payout in the app with its amount, date and reference. &ldquo;Paid&rdquo; appears only after a payout has been marked paid. When a payout is made, cash you still hold may be set off against it; the payout then shows both amounts.</li>
          <li>If any amount is recorded for a failed attempt, an order cancelled after you collected it, or anything else, it appears in the Earnings tab as its own line.</li>
          <li>If you think an earning, a payout or a cash figure is wrong, tell us (section 13).</li>
        </ul>
      </section>

      <section>
        <h2>10. Failed deliveries and cancellations</h2>
        <ul>
          <li>If you cannot complete a delivery, report it in the app with &ldquo;Can&rsquo;t complete this delivery?&rdquo; and choose the true reason (for example the customer cannot be reached, the address is wrong, the customer refused the order, a vehicle breakdown or an emergency).</li>
          <li>Before you have collected the order, this hands it back and it is offered to another rider.</li>
          <li>After you have collected the order, bring it back to {site.name}&rsquo;s pickup point without delay and do not collect any money for that attempt. {site.name} then decides whether to send it out again or cancel it.</li>
          <li>Before reporting that a customer cannot be reached, call the customer from the app.</li>
          <li>If an order is cancelled or given to another rider, the app tells you. If you already have the items, return them to the pickup point.</li>
        </ul>
      </section>

      <section>
        <h2>11. Fraud and misuse</h2>
        <p>You must not:</p>
        <ul>
          <li>Mark an order collected or delivered when it was not, or complete a delivery without handing over the items.</li>
          <li>Collect more or less than the amount shown, keep cash that belongs to {site.name}, or take payment to your own UPI or account.</li>
          <li>Use a false location, another person&rsquo;s account, or any tool that changes how the app works.</li>
          <li>Use customer details for anything other than the delivery.</li>
          <li>Abuse, threaten or harass customers, staff or other delivery partners.</li>
        </ul>
      </section>

      <section>
        <h2>12. Suspension and ending your account</h2>
        <ul>
          <li>{site.name} may pause (suspend) or close a delivery partner account that is used for fraud or misuse, that breaks these terms, or where that is needed to protect customers, staff or other partners. A paused account receives no delivery requests.</li>
          <li>You can stop delivering at any time: finish or hand back any delivery, hand over any cash you hold, and ask for your account to be deleted on the <Link href={RIDER_PUBLIC.deleteAccount}>Delete account page</Link>.</li>
          <li>Records of your deliveries, earnings, payouts and cash stay on file after an account is closed, as the <Link href={RIDER_PUBLIC.privacy}>Privacy Policy</Link> explains.</li>
        </ul>
      </section>

      <section>
        <h2>13. Disputes and support</h2>
        <p>If you disagree with something in the app (an earning, a payout, a cash figure, a rating or a suspension), contact us first at <a href={mailHref("MD Rider")}>{site.supportEmail}</a> or <a href={telHref}>{site.supportPhone}</a>, or see <Link href={RIDER_PUBLIC.support}>MD Rider help and support</Link>. Tell us the order number where there is one. We will look into it and reply.</p>
      </section>

      <section>
        <h2>14. The app</h2>
        <p>We work hard to keep the app accurate and available, but it is provided &ldquo;as is&rdquo;. Maps, routes and distances come from your phone&rsquo;s location and from map services and can be wrong; use your own judgement on the road and always put safety first.</p>
      </section>

      <section>
        <h2>15. Governing law</h2>
        <p>These terms are governed by the laws of India. Disputes are subject to the courts having jurisdiction over {site.city}, {site.state}.</p>
      </section>

      <section>
        <h2>16. Changes</h2>
        <p>We may update these terms; the date at the top shows the latest version. Continuing to use MD Rider after a change means you accept the updated terms.</p>
      </section>
    </RiderLegalPage>
  );
}
