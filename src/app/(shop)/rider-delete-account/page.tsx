import type { Metadata } from "next";
import Link from "next/link";
import { RiderLegalPage, mailHref } from "@/components/rider-public/rider-legal-page";
import { RIDER_PUBLIC } from "@/components/rider-public/rider-links";
import { RiderDeletionForm } from "@/components/rider-account/rider-deletion-form";
import { getRiderDeletionPublic } from "@/lib/data/rider-deletion";
import { site } from "@/config/site";

const PATH = "/rider-delete-account";
const title = "Delete your MD Rider account";
const description = `How a ${site.name} delivery partner asks for their MD Rider account and personal data to be deleted, without the app and without signing in: the steps, how we confirm it is you, what is deleted and what we must keep.`;

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: PATH },
  openGraph: { type: "website", siteName: site.seoName, locale: "en_IN", title: `${title} · MD Rider, by ${site.name}`, description, url: PATH },
};
/** Public settings only (cached for an hour, tag `settings`): nothing here is rendered per visitor. */
export const revalidate = 3600;

/**
 * The web address Google Play asks for: a delivery partner can ask for their account to be deleted here
 * without installing the app and without signing in. Every statement follows what migration 0084 does
 * (`admin_execute_rider_deletion`); keep this page, `/rider-privacy` and the Play data-safety answers in
 * step with it. A number of days is printed only when the owner has set `rider_account_deletion_days`.
 */
export default async function RiderDeleteAccountPage() {
  const { switchedOn, days } = await getRiderDeletionPublic();
  const mail = mailHref("Delete my MD Rider account");
  return (
    <RiderLegalPage title={title} barTitle="Delete account" current={PATH} updated="26 December 2026"
      intro={<><b>MD Rider, by {site.name}.</b> If you are a delivery partner of {site.name}, you can ask us to delete your MD Rider account and the personal data that goes with it. You can ask on this page without installing the app and without signing in, from inside the app, or by email. This page is only for delivery partner accounts; a {site.name} shopping account is deleted on <Link href="/delete-account">its own page</Link>.</>}>
      <section id="how">
        <h2>How to ask</h2>
        <ul>
          <li><b>On this page:</b> fill in the <a href="#request">request form</a> below. You do not need the app or your password.</li>
          <li><b>In the app:</b> open MD Rider, go to <b>Profile</b>, then <b>Account settings</b>, then <b>Delete account</b>.</li>
          <li><b>By email:</b> write to <a href={mail}>{site.supportEmail}</a> with the subject &ldquo;Delete my MD Rider account&rdquo; and your registered mobile number.</li>
        </ul>
      </section>

      <section id="steps">
        <h2>What happens, step by step</h2>
        <ol>
          <li><b>You send the request.</b> Nothing is deleted at this point.</li>
          <li><b>We confirm it is you.</b> See &ldquo;How we confirm it is you&rdquo; below. A request sent from inside the app is already confirmed by your sign-in.</li>
          <li><b>We settle what is open.</b> Any delivery you still hold is completed or handed back, cash you collected is handed over, and earnings not yet paid are settled with you.</li>
          <li><b>We delete the account.</b> Your sign-in and personal data are erased as listed under &ldquo;What is deleted&rdquo;. This cannot be undone.</li>
        </ol>
        {days > 0 ? <p>We complete it within {days} {days === 1 ? "day" : "days"} of confirming it is you.</p> : null}
      </section>

      <section id="request" className="scroll-mt-24">
        <h2>Request form</h2>
        <RiderDeletionForm switchedOn={switchedOn} days={days} />
      </section>

      <section id="identity">
        <h2>How we confirm it is you</h2>
        <ul>
          <li>Anyone can type a name and a number into a form, so a request from this page or by email is never acted on by itself.</li>
          <li>Our team calls the mobile number that is <b>registered on the delivery partner account</b> (not a number typed in the form), or confirms with you in person. Only then is the request marked as confirmed.</li>
          <li>If you ask from inside the app while signed in, your sign-in is the confirmation.</li>
          <li>If we cannot reach you, or the details do not belong to a delivery partner account, the request is closed and nothing is deleted.</li>
          <li>For your safety this page gives the same answer to every request. It does not say whether an account was found.</li>
        </ul>
      </section>

      <section id="open-work">
        <h2>If you hold a delivery or cash</h2>
        <ul>
          <li><b>A delivery in hand:</b> the app does not take a deletion request while you hold an order. Complete it, or hand it back with &ldquo;Can&rsquo;t deliver&rdquo;, first. A request sent from this page waits until the delivery is over.</li>
          <li><b>Cash and UPI you collected:</b> cash collected from customers must be handed over to {site.name}, and UPI payments you collected must be confirmed by our staff, before the account is deleted.</li>
          <li><b>Earnings not paid yet:</b> they are settled with you before the account is deleted.</li>
          <li>When you ask from inside the app, the app sets you offline and closes any delivery request that was waiting for your answer.</li>
        </ul>
      </section>

      <section id="deleted">
        <h2>What is deleted</h2>
        <ul>
          <li><b>Your sign-in:</b> the email address and password you sign in with, and every signed-in session. The sign-in cannot be used again on any phone.</li>
          <li><b>Your profile:</b> name, mobile number, email address, profile photo and app settings such as your language.</li>
          <li><b>Your delivery partner details:</b> vehicle number, driving licence number, the last four digits of your Aadhaar, your emergency contact and your last known position.</li>
          <li><b>Location history:</b> the location points that were saved with your deliveries.</li>
          <li><b>Notifications:</b> the notifications shown to you in the app and this account&rsquo;s alert (push) registrations.</li>
          <li><b>Your application:</b> the application form you sent to join as a delivery partner.</li>
          <li>Addresses saved on the account, if there are any.</li>
        </ul>
      </section>

      <section id="kept">
        <h2>What we keep, and why</h2>
        <p>These records stay, attached to a record that reads &ldquo;Deleted rider&rdquo; with no name, phone number, email address or document number:</p>
        <ul>
          <li><b>Delivery records:</b> which orders were delivered and when (offered, accepted, collected, delivered), the distance and the earning. They belong to the customers&rsquo; orders and to {site.name}&rsquo;s accounts.</li>
          <li><b>Cash records:</b> cash and UPI collected from customers and the hand-overs to {site.name}. These are accounting records.</li>
          <li><b>Earnings and payouts:</b> the amounts earned and paid. These are accounting records of money paid to you.</li>
          <li><b>Delivery photos:</b> a photo of a delivered order is the customer&rsquo;s proof that the order reached them.</li>
          <li><b>Delivery code history:</b> when a delivery code was asked for and checked. It holds no code and no phone number.</li>
          <li><b>Ratings:</b> ratings that customers gave for a delivery. They no longer name you.</li>
          <li><b>Staff activity records:</b> the record of what our staff did on your account, with your personal details removed, and the record that the account was deleted.</li>
          <li><b>Support conversations:</b> messages exchanged with our support team stay with our support records.</li>
        </ul>
        <p>Financial and delivery records are kept for as long as Indian tax and accounting laws require. See the <Link href={RIDER_PUBLIC.privacy}>MD Rider Privacy Policy</Link>.</p>
      </section>

      <section id="change">
        <h2>If you change your mind</h2>
        <p>Until the account is deleted you can withdraw the request: in the app under <b>Profile</b>, <b>Account settings</b>, tap <b>Cancel request</b>, or tell us by email or on the phone. Once the account is deleted it cannot be brought back. To deliver with {site.name} again you would apply again on the <Link href={RIDER_PUBLIC.apply}>Apply page</Link>.</p>
      </section>

      <section id="shopping">
        <h2>Your shopping account is separate</h2>
        <p>If you also order from {site.name} as a customer, that is a different account (it signs in with a mobile number and an OTP). Deleting your delivery partner account does not change it. To delete the shopping account, see <Link href="/delete-account">Delete your {site.name} account</Link>.</p>
      </section>
    </RiderLegalPage>
  );
}
