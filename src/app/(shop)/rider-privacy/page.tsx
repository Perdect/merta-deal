import type { Metadata } from "next";
import Link from "next/link";
import { RiderLegalPage, mailHref, telHref } from "@/components/rider-public/rider-legal-page";
import { RIDER_PUBLIC } from "@/components/rider-public/rider-links";
import { site } from "@/config/site";

const title = "MD Rider Privacy Policy";
const description = `What the MD Rider delivery partner app of ${site.name} collects (account details, location while you are online, delivery records, photos, earnings), why, who sees it and how to have it deleted.`;

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: RIDER_PUBLIC.privacy },
  openGraph: { type: "article", siteName: site.seoName, locale: "en_IN", title, description, url: RIDER_PUBLIC.privacy },
};
export const revalidate = 3600;

/**
 * Privacy policy for delivery partners (the page Google Play links from the MD Rider listing).
 * Every statement is written from the rider app's code and tables; keep it, section 10 of `/privacy` and
 * the data-safety table in `android/store-listing/rider-listing.md` in step with what is really collected.
 */
export default function RiderPrivacyPage() {
  return (
    <RiderLegalPage title={title} barTitle="Privacy Policy" current={RIDER_PUBLIC.privacy} effective="26 December 2026" updated="26 December 2026"
      intro={<>This policy is for delivery partners who use <b>MD Rider</b>, the delivery partner app of {site.name} (the Android app <span className="whitespace-nowrap">com.mertadeal.rider</span> and the same app in a browser at mertadeal.com/rider). It explains what personal data the app collects, why we need it, who sees it and the choices you have. We process personal data in line with India&rsquo;s Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000. We never sell your personal data. If you shop with {site.name} as a customer, the <Link href="/privacy">customer Privacy Policy</Link> applies to that.</>}>
      <section>
        <h2>1. Who we are</h2>
        <p>{site.name} is a local kirana and home delivery service in {site.city}, {site.state}, India. {site.name} runs MD Rider and decides how the data described here is used. You can reach us at <a href={mailHref("Privacy")}>{site.supportEmail}</a> or <a href={telHref}>{site.supportPhone}</a>.</p>
      </section>

      <section>
        <h2>2. Information you give us when you join</h2>
        <p>You cannot create an account inside the app. You apply on our <Link href={RIDER_PUBLIC.apply}>Apply page</Link>, our team calls you to check the details, and then we create your sign-in. From your application and that call we keep:</p>
        <ul>
          <li>Your full name, mobile number and email address.</li>
          <li>Your vehicle type and vehicle number.</li>
          <li>Your driving licence number (not needed for a bicycle).</li>
          <li>The last four digits of your Aadhaar number. We do not collect the full number.</li>
          <li>An emergency contact number.</li>
          <li>Any note you wrote on the application.</li>
        </ul>
        <p>The app does not ask you to upload photos or copies of your licence, Aadhaar or any other document.</p>
      </section>

      <section>
        <h2>3. Email address, mobile number and password</h2>
        <ul>
          <li><b>Email address:</b> you sign in with it, and we send a password reset link to it when you ask for one.</li>
          <li><b>Password:</b> it is stored only in encrypted (hashed) form by our sign-in provider. We cannot read it.</li>
          <li><b>Mobile number:</b> our staff use it to call you about a delivery or your account. The customer whose order you are carrying can call you on it until the order is delivered.</li>
        </ul>
      </section>

      <section>
        <h2>4. Your rider profile</h2>
        <ul>
          <li>The details from section 2. You can see them in the app under Profile, and change your vehicle and document details there.</li>
          <li><b>Profile photo (optional):</b> if you add one, the app makes it small on your phone before sending it. It is kept in a public file folder so that the customer&rsquo;s order screen and our staff screens can show it.</li>
          <li>Your account status (waiting, active or paused), whether you are online, your language choice (English or Hindi), the rating customers give your deliveries and your delivery count.</li>
        </ul>
      </section>

      <section>
        <h2>5. Your precise location (GPS)</h2>
        <p>MD Rider uses your phone&rsquo;s precise location. This is how it works:</p>
        <ul>
          <li><b>When it starts:</b> when you tap Go online. The first time, you are asked to allow location. Without it you cannot go online.</li>
          <li><b>While it runs:</b> the app reads your location only while you are online or hold a delivery, <b>and</b> only while the app is open on your screen. It sends your position, its accuracy, direction and speed to {site.name} every few seconds while you move, and about every 20 seconds while you stand still.</li>
          <li><b>Why we need it:</b> to offer you delivery requests near you, to show you the route and distance to the customer, to show the customer and our staff where the order is, and to let our staff see when a rider holding an order cannot be reached.</li>
          <li><b>When it stops:</b> when you go offline with no delivery in hand, when you sign out, when you close the app, when the app goes to the background or the screen is locked, and when you turn location off for the app.</li>
        </ul>
        <p><b>No background location.</b> MD Rider does not collect your location in the background or when the app is closed. The Android app asks only for location while the app is in use. It does not ask for background location and runs no background location service.</p>
        <p><b>What is saved:</b> your latest position is kept on your rider record and is replaced by each new one. While you hold a delivery, each position is also saved with that delivery, so the route of the delivery can be seen later if there is a complaint or a dispute.</p>
      </section>

      <section>
        <h2>6. Delivery requests and delivery history</h2>
        <ul>
          <li>The delivery requests sent to you and whether you accepted, declined or missed each one, with the time.</li>
          <li>For each delivery you accept: the order, when you collected it, when you reached the customer, when it was delivered, the distance and how the order was collected (a tap or a scan of the label).</li>
          <li>If you report that a delivery could not be completed: the reason you chose and any note you wrote.</li>
          <li>A record of delivery OTP activity for the order (for example that a wrong code was entered). The OTP itself is never shown to you and is never stored in readable form.</li>
          <li>Ratings and comments customers give for your deliveries.</li>
          <li>The notifications the app sent you, and a record when staff change your account or when you sign out while holding an order.</li>
        </ul>
        <p>Before you accept a request you see the delivery area, the items and the amount to collect, but not the customer&rsquo;s name, phone number or full address. After you accept, you see those too, for that delivery only.</p>
      </section>

      <section>
        <h2>7. Camera and photos</h2>
        <p>The app uses the camera only when you tap a button that needs it:</p>
        <ul>
          <li><b>Scanning the order label:</b> the camera picture is read on your phone to find the code on the label. Only that code is sent to us. No picture or video is saved.</li>
          <li><b>Delivery photo:</b> when {site.name} asks for a photo of the delivered order, you take one photo of the bag at the door. No faces or ID cards are needed. The app makes the photo smaller on your phone and redraws it, which removes the location and phone details that a camera saves inside a photo file. The photo is kept in a private folder. Only our staff, the customer of that order and you can open it. It cannot be changed or deleted from the app; taking it again marks the older photo as replaced.</li>
          <li><b>Profile photo:</b> see section 4. Only the one picture you choose is sent.</li>
        </ul>
        <p>The app does not look through your photo gallery and does not record video or sound.</p>
      </section>

      <section>
        <h2>8. Earnings, payouts and cash</h2>
        <ul>
          <li><b>Earnings:</b> the amount for each completed delivery and how it was worked out, and any other amount {site.name} adds for you.</li>
          <li><b>Payouts:</b> each payout {site.name} makes to you: the amount, date, status and reference number, and any cash set off against it.</li>
          <li><b>Cash and UPI collected:</b> for a cash on delivery order, the amount you collected and whether the customer paid in cash or by UPI, and each hand-over of cash to {site.name} as recorded by our staff.</li>
        </ul>
        <p>The app does not collect your bank account number, card details or UPI ID. Payouts are made by {site.name} outside the app and then recorded in it. When a customer pays by UPI at the door, they pay {site.name}&rsquo;s own QR code shown in the app.</p>
      </section>

      <section>
        <h2>9. Device information and notifications</h2>
        <ul>
          <li><b>Notifications (optional):</b> if you turn on alerts, we save the notification address your browser gives us for your device, with its keys and a short description of the browser and phone. We use it to alert you about delivery requests and changes to them. You can turn notifications off in your phone&rsquo;s settings at any time.</li>
          <li><b>On your phone:</b> the app keeps a sign-in cookie so you stay signed in, and small settings such as your language, your alert sound choice and which requests you have already seen.</li>
          <li><b>Technical records:</b> as with any website, the servers that run the app receive your IP address and browser type when the app connects, and our sign-in provider keeps a record of your sign-in sessions.</li>
        </ul>
        <p>The app does not read your contacts, SMS, call log or files, and it shows no advertising.</p>
      </section>

      <section>
        <h2>10. How we use your data</h2>
        <ul>
          <li>To create and manage your delivery partner account.</li>
          <li>To offer you delivery requests and let you carry them out: route, customer details, payment to collect, OTP and photo steps.</li>
          <li>To show customers who is bringing their order and where it is.</li>
          <li>To work out and record your earnings, payouts and the cash you hold.</li>
          <li>To contact you about deliveries, your account and support requests.</li>
          <li>To handle complaints and disputes, prevent fraud and misuse, keep the service secure and meet tax and legal obligations.</li>
        </ul>
      </section>

      <section>
        <h2>11. Who sees your data</h2>
        <ul>
          <li><b>The customer whose order you are carrying</b> sees your name, photo, vehicle type and number and rating on their order, and your live location from the time you accept the order until it is delivered. They can call you during that time. After delivery they no longer see your location. They can see the delivery photo of their own order.</li>
          <li><b>{site.name} staff</b> who manage orders and riders see your profile, status, location while you are online or on a delivery, delivery history, earnings, payouts and cash records.</li>
          <li><b>Service providers</b> who run parts of the service for us: Supabase (database, sign-in and file storage), Hostinger (website hosting), Google Maps Platform (maps, routes and place search; your position is sent to Google to draw the map and work out a route) and your phone&rsquo;s notification service from Google or Apple (if you turn on alerts). They may process data outside India under their own security commitments.</li>
          <li><b>Authorities</b>, when required by law or to protect our customers and partners.</li>
        </ul>
        <p>We do not sell your data and we do not share it with advertisers.</p>
      </section>

      <section>
        <h2>12. Security and storage</h2>
        <ul>
          <li>Data is sent over encrypted connections (HTTPS).</li>
          <li>Access rules in the database let you read only your own record and your own deliveries, and let a customer see a rider only during their own delivery.</li>
          <li>Delivery photos are kept in a private folder and opened through links that work for a few minutes.</li>
          <li>Passwords and delivery OTPs are stored only in hashed form.</li>
          <li>Staff access is limited to people who need it to run orders and deliveries.</li>
        </ul>
        <p>Your data is stored on the systems of the service providers named in section 11.</p>
      </section>

      <section>
        <h2>13. How long we keep it, and deletion</h2>
        <ul>
          <li>We keep your account and profile while you are a delivery partner.</li>
          <li>Delivery, cash, earning and payout records are kept for as long as Indian tax and accounting laws require, even after an account is deleted.</li>
          <li>The location points saved with a delivery (section 5) stay with that delivery&rsquo;s record while you are a delivery partner. The app has no timer that removes them automatically. They are deleted when your account is deleted.</li>
          <li>Delivery photos stay with the order they belong to, also after an account is deleted: they are the customer&rsquo;s proof of delivery.</li>
          <li>If you applied but did not join, you can ask us to delete your application.</li>
        </ul>
        <p>To stop being a delivery partner and have your personal details removed, use the <Link href={RIDER_PUBLIC.deleteAccount}>Delete account page</Link>. It works without the app and without signing in, and it explains what is removed and what we must keep.</p>
      </section>

      <section>
        <h2>14. Your rights and choices</h2>
        <ul>
          <li><b>See and correct:</b> your details are in the app under Profile. Ask us to correct anything you cannot change yourself.</li>
          <li><b>Location:</b> you can turn location off for MD Rider in your phone&rsquo;s settings (on Android: Settings, Apps, MD Rider, Permissions). Without location you cannot go online or receive delivery requests, and during a delivery the customer and our staff cannot see where the order is.</li>
          <li><b>Camera:</b> you can refuse or turn off camera access. You can still collect an order with the button instead of a scan, but you cannot take a delivery photo when one is asked for.</li>
          <li><b>Notifications:</b> you can turn them off for MD Rider in your phone&rsquo;s settings. Delivery requests then reach you only while the app is open on your screen.</li>
          <li><b>Going offline:</b> go offline whenever you hold no delivery, and the app stops reading your location.</li>
          <li><b>Copy or deletion:</b> ask for a copy of your data, or for your account to be deleted (section 13).</li>
          <li><b>Consent and complaints:</b> withdraw consent, raise a complaint, or nominate someone to act for you, by contacting us (section 17).</li>
        </ul>
      </section>

      <section>
        <h2>15. Children</h2>
        <p>MD Rider is only for adult delivery partners, aged 18 or older. We do not knowingly create a delivery partner account for anyone under 18.</p>
      </section>

      <section>
        <h2>16. Changes to this policy</h2>
        <p>We will update this page when our practices change and show the new date at the top. See also the <Link href={RIDER_PUBLIC.terms}>MD Rider Terms and Conditions</Link>.</p>
      </section>

      <section>
        <h2>17. Privacy questions and grievances</h2>
        <p>For any privacy question, concern or complaint, write to our Grievance Officer at <a href={mailHref("Privacy")}>{site.supportEmail}</a> with the subject &ldquo;Privacy&rdquo;, or call <a href={telHref}>{site.supportPhone}</a>. We will acknowledge and resolve it within the time limits set by Indian law. You may also approach the Data Protection Board of India.</p>
      </section>
    </RiderLegalPage>
  );
}
