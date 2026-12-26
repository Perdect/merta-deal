import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/shop/legal-page";
import { site } from "@/config/site";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${site.name} collects, uses and protects your personal data when you shop for groceries in ${site.city}.`,
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="26 December 2026"
      intro={<>This policy explains what personal data {site.name} collects when you use mertadeal.com or the {site.name} app, why we need it, who we share it with and the choices you have. We process personal data in line with India&rsquo;s Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000. We never sell your personal data.</>}>
      <section>
        <h2>1. Data we collect</h2>
        <ul>
          <li><b>Account:</b> your mobile number, name, and (if you add them) email address and profile photo. You sign in with a one-time code sent to your mobile number, so there is no password to keep. A PIN set on an older account is stored only in encrypted (hashed) form; we cannot read it.</li>
          <li><b>Guest browsing:</b> if you shop without signing in, we create an anonymous guest session so your cart works.</li>
          <li><b>Addresses and location:</b> the delivery addresses you save, including a map pin. We read your device&rsquo;s location only when you tap &ldquo;use my location&rdquo; and allow it.</li>
          <li><b>Orders:</b> items, cart, coupons used, order history, delivery OTPs, ratings and reviews, and support conversations.</li>
          <li><b>Service requests:</b> if you send a gift, sweets, bulk or pickup and drop request, we keep your name, mobile number, the locations and the details you enter, so we can reply and arrange it. The same applies to details you send through the List Your Business form.</li>
          <li><b>Payments:</b> you pay by UPI in your own UPI app, or by cash or UPI on delivery. We never see your UPI PIN, card or bank details. We keep the payment status, the amount and the UPI reference if you give it to us. If we offer card or net banking, those details are entered on the payment company&rsquo;s own secure checkout and are not stored by us. We also keep your Merta Wallet transactions.</li>
          <li><b>Notifications:</b> if you allow notifications, a device token so we can send order updates.</li>
          <li><b>Technical:</b> sign-in cookies that keep you logged in, and small settings stored on your device (such as your selected location). We do not use advertising cookies.</li>
        </ul>
      </section>
      <section>
        <h2>2. Why we use it</h2>
        <ul>
          <li>To create your account, take and deliver your orders, collect payment and process refunds.</li>
          <li>To show delivery charges, timings and availability for your area.</li>
          <li>To send order, delivery and refund updates, and to answer support requests.</li>
          <li>To prevent fraud and misuse, keep the service secure, and meet tax and legal obligations.</li>
        </ul>
      </section>
      <section>
        <h2>3. Who we share it with</h2>
        <ul>
          <li><b>The delivery partner</b> receives your name, phone number and delivery address. While your order is out for delivery, the partner&rsquo;s live location is shared with you for tracking.</li>
          <li><b>Service providers</b> who run parts of the service for us: Supabase (database and sign-in), Hostinger (website hosting), our SMS provider (sign-in codes), Google Maps (maps and address search) and your phone&rsquo;s notification service from Google or Apple (if you allow notifications). They may process data outside India under their own security commitments.</li>
          <li><b>Authorities</b>, when required by law or to protect our customers and partners.</li>
        </ul>
      </section>
      <section>
        <h2>4. How long we keep it</h2>
        <p>We keep your account data while your account is active. Order, invoice and payment records are kept for as long as Indian tax and accounting laws require, even after an account is deleted. Support conversations are kept to resolve disputes.</p>
      </section>
      <section>
        <h2>5. Your rights and choices</h2>
        <ul>
          <li>See and correct your profile and addresses any time in <Link href="/account">your account</Link>.</li>
          <li>Turn notifications off in your device or account settings.</li>
          <li>Ask for a copy of your data, or ask us to delete your account from <Link href="/account/settings">Account → Settings → Delete account</Link> (<Link href="/delete-account">how it works</Link>). We confirm with you, finish any open orders or refunds, then remove your personal data (wallet balance is forfeited once the account is removed).</li>
          <li>Withdraw consent, raise a complaint, or nominate someone to act for you, by contacting us below.</li>
        </ul>
      </section>
      <section>
        <h2>6. Security</h2>
        <p>Data is sent over encrypted connections (HTTPS), access is limited to people who need it, and delivery partners and staff can see only the orders they handle.</p>
      </section>
      <section>
        <h2>7. Children</h2>
        <p>{site.name} is meant for adults. Anyone under 18 should use it with a parent or guardian.</p>
      </section>
      <section>
        <h2>8. Grievances</h2>
        <p>For any privacy concern or complaint, write to our Grievance Officer at <a href={`mailto:${site.supportEmail}`}>{site.supportEmail}</a> with the subject &ldquo;Privacy&rdquo;. We will acknowledge and resolve it within the time limits set by Indian law. You may also approach the Data Protection Board of India.</p>
      </section>
      <section>
        <h2>9. Changes</h2>
        <p>We will update this page when our practices change and show the new date at the top. See also our <Link href="/terms">Terms and Conditions</Link>.</p>
      </section>
      <section>
        <h2>10. Delivery partners (MD Rider app)</h2>
        <p>If you deliver for {site.name} with the MD Rider app, the full policy for you is the <Link href="/rider-privacy">MD Rider Privacy Policy</Link>. In short, we also keep:</p>
        <ul>
          <li><b>Your details:</b> name, mobile number, email address, profile photo, vehicle type and number, driving licence number, the last four digits of your Aadhaar and an emergency contact, as given when you joined.</li>
          <li><b>Your location:</b> your phone&rsquo;s precise location while you are online or on a delivery and the app is open on the screen. We use it to offer you nearby orders and to show the customer and our staff where the order is. We do not read your location when you are offline or when the app is closed.</li>
          <li><b>Delivery records:</b> the orders you accepted and delivered, delivery photos where one is asked for, cash and UPI you collected, your earnings, payouts and ratings.</li>
          <li><b>Notifications:</b> a notification token for your device, if you allow alerts for new delivery requests.</li>
        </ul>
        <p>The customer whose order you are carrying sees your name, photo and live location until it is delivered, and can call you. To leave and have your details removed, use the <Link href="/rider-delete-account">MD Rider account deletion page</Link> or write to <a href={`mailto:${site.supportEmail}`}>{site.supportEmail}</a>. Delivery, cash and payout records are kept for as long as Indian tax and accounting laws require.</p>
      </section>
    </LegalPage>
  );
}
