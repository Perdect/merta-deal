import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/shop/legal-page";
import { site } from "@/config/site";

export const metadata: Metadata = {
  title: "Delete your account",
  description: `How to delete your ${site.name} account and personal data, what is removed and what we must keep by law.`,
  alternates: { canonical: "/delete-account" },
};

/**
 * Public page Google Play asks for (a web address where an account can be deleted without the app).
 * It says only what really happens: the request is a support ticket (DeleteAccountRequest) that staff act on.
 */
export default function DeleteAccountPage() {
  const mail = `mailto:${site.supportEmail}?subject=${encodeURIComponent("Delete my account")}`;
  return (
    <LegalPage title="Delete your account" updated="16 December 2026"
      intro={<>You can ask us to delete your {site.name} account and personal data at any time, from the {site.name} app, from mertadeal.com, or by email if you no longer have the app.</>}>
      <section>
        <h2>In the app or on the website</h2>
        <ol className="list-decimal pl-5">
          <li>Open <Link href="/account/settings">Account → Settings</Link> and sign in with your mobile number.</li>
          <li>Find <b>Delete account</b> and tap <b>Request account deletion</b>.</li>
          <li>Tap <b>Send request</b>. You can follow the request in Help &amp; support.</li>
        </ol>
      </section>
      <section>
        <h2>By email</h2>
        <p>Write to <a href={mail}>{site.supportEmail}</a> with the subject &ldquo;Delete my account&rdquo; and the mobile number you use with {site.name}. We confirm with you on that number first, so that nobody else can delete your account.</p>
      </section>
      <section>
        <h2>What happens next</h2>
        <p>Our team confirms the request with you, finishes or cancels any open order or refund, and then deletes the account. Nothing is deleted before you confirm.</p>
      </section>
      <section>
        <h2>What is deleted</h2>
        <ul>
          <li>Your profile: name, mobile number, email address and photo.</li>
          <li>Saved addresses and map pins, cart, wishlist and notification settings.</li>
          <li>Your Merta Wallet balance and reward points. They are lost when the account is deleted and cannot be paid out.</li>
        </ul>
      </section>
      <section>
        <h2>What we keep</h2>
        <p>Order, invoice and payment records, for as long as Indian tax and accounting laws require. Support conversations are kept where they are needed to resolve a dispute. See our <Link href="/privacy">Privacy Policy</Link>.</p>
      </section>
      <section>
        <h2>Delete some data only</h2>
        <p>You can keep your account and remove saved addresses in <Link href="/account/addresses">Account → Addresses</Link>, or write to us about anything else you want removed.</p>
      </section>
    </LegalPage>
  );
}
