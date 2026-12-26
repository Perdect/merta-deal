# Google Play: everything to fill in for the rider app (MD Rider)

Package `com.mertadeal.rider` · file to upload `android/release/MertaDealRider-1.0.0.aab` (version 1.0.0, code 1,
targets Android 16 / API 36) · developer account "Merta Deal" (personal) · written 26 December 2026.

The app opens https://mertadeal.com/rider, so what riders and Google's reviewers see is whatever is live on the
website that day. **Deploy the website first, then send the app for review** (checklist in section 13).

Other sheets: `rider-data-safety.md` (the Data safety form, answer by answer), `play-policy-notes.md` (what
Google's rules say, with links), `rider-permissions-audit.md` (the Android permissions), `listing.md` (the
customer app).

Text inside a grey box is ready to copy and paste as it is.

---

## 1. App name (30 characters at most)

```
MD Rider: Merta Deal Delivery
```

29 characters. A shorter choice if you prefer: `MD Rider` (8). "MD Rider – Merta Deal Delivery Partner" is 37
characters and will not fit.

## 2. Short description (80 characters at most)

```
The delivery partner app of Merta Deal: accept orders, navigate and deliver.
```

76 characters.

## 3. Full description (4,000 characters at most)

```
MD Rider is the app for delivery partners of Merta Deal, the online kirana and delivery service of Merta City, Rajasthan. Partners use it to receive delivery requests, reach the customer and complete each order.

Delivery requests
• Go online when you are ready to work and offline when you are done
• See each request before you decide: pickup point, delivery area, distance, number of items, cash to collect and the amount you earn for that delivery
• Accept or decline

On a delivery
• Three steps: collect the order, go to the customer, hand it over
• A map on every step with the customer's location, and Navigate to guide you there
• Call the customer with one tap
• Record the cash or UPI payment you receive from the customer
• Complete the delivery with the one-time code (OTP) the customer gives you
• Take a photo of the delivered order when the shop asks for one
• Report a delivery you could not complete, with the reason

Earnings and records
• Today's deliveries and earnings on the home screen
• Earnings for today, this week and this month, and the status of your payouts
• The cash you collected from customers and still have to hand over to the shop
• A list of your past deliveries

Language and alerts
• English and Hindi
• Alerts for new delivery requests

Who can use it
MD Rider is only for delivery partners approved by Merta Deal. You cannot create an account inside the app. To apply, visit https://mertadeal.com/delivery-partner and our team will contact you. To order groceries, install the Merta Deal app instead.

Location
MD Rider collects your phone's precise location to offer you nearby orders, to show you the route, and to let the shop and the customer see where their delivery is. Location is collected only while you are online or on a delivery and the app is open on your screen. It is not collected when you are offline, when the app is closed or when it is in the background. The app explains this and asks for your agreement before your phone asks for the location permission.

Camera
The camera opens only when you tap to take a delivery photo or to scan the label on an order bag.

Your data
Privacy policy: https://mertadeal.com/rider-privacy
Terms for delivery partners: https://mertadeal.com/rider-terms
Delete your account: https://mertadeal.com/rider-delete-account

Help
https://mertadeal.com/rider-support
support@mertadeal.com
+91 88750 20202
```

2,395 characters.

Why it is written this way: every line is something the app does today. There are no earning figures and no
promises about income, order numbers or delivery time, and no list of search words: Google's listing rules
ask for a short, plain description and forbid repeated keywords, ranking words and price claims.

Two lines depend on the shop's own settings, so check them before you paste:
- "Take a photo of the delivered order when the shop asks for one": the photo step exists; it is asked for only
  while Admin → Settings → "Rider must photograph the delivered order" is on.
- "Alerts for new delivery requests": the ring inside the open app works. Notifications to a closed app need
  the real service-role key in Hostinger (no push has gone out since the move to Hostinger). Either paste the
  key before launch or keep this line as it is: it stays true because of the in-app ring.

## 4. Category, tags, contact details

| Field | Value |
|---|---|
| App or game | App |
| Category | **Business** |
| Tags | Play Console offers its own list. Search it for "delivery" and "business" and pick only tags that plainly fit, five at most. Fewer is fine; a tag that is a stretch is against Google's rules. (The exact tag names were not checked.) |
| Email | support@mertadeal.com |
| Phone | +91 88750 20202 |
| Website | https://mertadeal.com/delivery-partner |
| Countries | India only |
| Price | Free |
| Contains ads | No |

## 5. Privacy policy and account deletion

| Field in Play Console | Value |
|---|---|
| App content → Privacy policy | `https://mertadeal.com/rider-privacy` |
| Data safety → Data deletion → Delete account URL | `https://mertadeal.com/rider-delete-account` |

Both pages answered "not found" on 26 December 2026 because they were not deployed yet. Google opens these
links during review: paste them only after you have opened each one yourself on a phone that is not signed in.

Also for reference (not Play Console fields): terms `https://mertadeal.com/rider-terms`, help
`https://mertadeal.com/rider-support`.

## 6. App access: sign-in for Google's reviewers

Riders cannot register themselves, so Google's reviewer needs an account that you create.

**What you do (owner):**

1. Admin → Riders → **Add rider**. Name: **Play Review**. Use an email address that is used for nothing else and
   a password that is used nowhere else. Approve the rider so the account is active.
2. Leave the rider **offline**. Do not add it to Preferred riders and never assign an order to it by hand.
3. Play Console → App content → **App access** → "All or some functionality is restricted" → Add instructions.
   Type the email and the password into Play Console's own boxes yourself. **Do not write the password in this
   file, in chat or anywhere else.**
4. Paste the note below into the instructions box.
5. Keep this account working for as long as the app is on Google Play. Google can re-check the app at any time,
   and its rule is that the sign-in details must always work. Do not suspend or delete it after approval, and
   if you ever change its password, change it in Play Console the same day.

**Note to paste (English, as Google asks):**

```
MD Rider is the work app for delivery partners of Merta Deal, a grocery delivery service in Merta City, Rajasthan, India. Accounts are created by Merta Deal staff after an application is approved, so the app has no sign-up screen.

Sign in: open the app, enter the email and password given here, tap Sign in. There is no OTP, no two-step verification and no location restriction on sign-in.

What you will see: the Home screen with an Online switch (the account is offline), and the tabs Home, Deliveries, Earnings and Profile. This review account has no delivery history, so Deliveries and Earnings are empty.

Location: tap "Go online" on Home. The app first shows its own disclosure (what location is collected, when and why) with "Agree and continue"; only then does Android ask for the location permission. Location is used in the foreground only. Please go offline again before you leave.

Delivery screens: a delivery request is offered only to partners who are near the shop in Merta City when a customer's order is packed, so no request will arrive during review. The delivery steps (collect the order, go to the customer, delivery OTP) are shown in the store listing screenshots.

Camera: the camera is opened by the browser only when a partner taps to take a delivery photo or to scan an order label during a delivery. The app itself declares no camera permission.

Account deletion: Profile → Account settings → Delete account, or https://mertadeal.com/rider-delete-account

Contact: support@mertadeal.com, +91 88750 20202
```

Before pasting, check two lines against the live app: the name of the delete option under Profile, and that
the Go online sheet's button really reads "Agree and continue".

**Why the reviewer may go online:** an order is offered only to riders within the delivery range of the shop
(`dispatch_radius_km`, 8 km unless you changed it) who have a location fix, so a reviewer anywhere else gets no
order. This lets Google see the location disclosure, which it looks for. If the reviewer leaves the account
online, it is set offline by itself after the idle time in Settings.

**What the reviewer cannot see:** the delivery steps, because they need a real order. If Google writes back
asking for them, reply with a short screen recording of one real delivery from your own phone.

## 7. Location and camera: what applies and what to say

### Background location: does not apply

MD Rider uses location **in the foreground only**. The app does not ask for the background location permission
(`ACCESS_BACKGROUND_LOCATION`) and has no foreground service, so:

- Play Console should **not** show the location declaration form, and there is nothing to fill in.
- The phone's permission dialog offers "While using the app" and "Only this time". There is no "Allow all the
  time".
- Do not tick or describe background location anywhere.

If Play Console or a reviewer asks why the app needs location, use this:

```
MD Rider is the work app of Merta Deal's delivery partners. It uses precise location in the foreground only. Location is collected while the partner is online or carrying an order and the app is open on the screen, for three things: (1) to offer a packed order to an available partner near the shop, (2) to show the partner the route to the customer, and (3) to show the shop and that order's customer where the delivery is. The app does not declare ACCESS_BACKGROUND_LOCATION and has no foreground service: no location is collected when the partner is offline, when the app is closed or when the screen is off. Before the system permission prompt, the app shows its own disclosure of what is collected and why, and continues only after the partner taps "Agree and continue". Location is never used for advertising or analytics.
```

Coming later, not for this release: from 27 January 2027 an app that **targets Android 17 (API 37)** and asks for
precise location must file a short declaration saying why approximate location is not enough. Version 1.0.0
targets API 36, so it is not asked. When the app is rebuilt for API 37, the paragraph above is the answer.

### Camera

The app's Android manifest has **no camera permission**, so Play's listing shows none and there is no camera
form to fill in. The camera is reached through Chrome, only on the rider's tap. If Google asks, use this:

```
MD Rider does not declare the CAMERA permission. It is a Trusted Web Activity, and the camera is opened by the browser only when the delivery partner taps a button: (1) to take one photo of the delivered order as proof of delivery; the photo is reduced in size, its hidden file details (location, phone model, time) are removed, and it is uploaded to private storage where only shop staff, that order's customer and the partner on that delivery can view it; (2) to scan the label on an order bag at pickup; the code is read on the phone and no picture is uploaded. The app shows a disclosure before the first delivery photo. It does not request access to the phone's photo gallery.
```

### Notifications

Nothing to declare. The app asks for the notification permission only when the rider taps **Enable alerts**.

## 8. Release notes, screenshots, icon, feature graphic

### Release notes for 1.0.0 (paste under "Release notes", language en-IN or en-US)

```
First release of MD Rider for Merta Deal delivery partners.
• Receive delivery requests and accept or decline them
• Three-step deliveries with a map, Navigate and Call
• Complete deliveries with the customer's OTP
• Earnings, payouts and cash to hand over
• English and Hindi
```

276 characters. (Play's limit for release notes is 500 characters per language: from memory, not
re-read.)

### Phone screenshots (upload in this order)

The six files in `android/store-listing/rider/phone-screenshots/`, each 1080 x 1920, no transparency, which is
what Google asks for (2 to 8 pictures, 9:16, at least four of 1080 px or more to be eligible for promotion).

Play has no caption field under a screenshot. Use these lines as the **alt text** of each picture (140
characters at most) and as the wording if captions are ever drawn on the pictures.

| File | Caption / alt text | Length |
|---|---|---|
| `1-home-waiting.png` | Home screen: online and waiting for orders, with today's deliveries, earnings and cash to hand over. | 100 |
| `2-delivery-request.png` | A delivery request showing the distances, the pickup point, the delivery area and the amount for the delivery. | 110 |
| `3-collect-order.png` | Step 1, collect the order: the items, the cash to collect from the customer and the map. | 88 |
| `4-go-to-customer.png` | Step 2, go to the customer: the route on the map with Navigate, Call and I have arrived. | 88 |
| `5-send-otp.png` | Step 3, hand over: record cash or UPI received, send the delivery OTP and complete the order. | 93 |
| `6-earnings.png` | Earnings for today, this week and this month, and the cash collected for the shop. | 82 |

What to know about these pictures:
- They are the app's own screens with **sample orders and sample names** (no real customer), taken from the
  preview pages.
- The map in them is an OpenStreetMap preview map. The live app draws Google's map. Google's rule is that
  screenshots show the real app, so the safest set is six screenshots taken on a real phone from the live app
  (your own test order, no real customer's name or address visible). The current six are close, not identical.
- Do not add words such as "Best", "No. 1", "Free", prices or "Download now" to any picture. If text is drawn on
  a picture it may cover at most a fifth of it.

### App icon (512 x 512, 32-bit PNG, at most 1024 KB)

| File | What it is | Fits Google's rule? |
|---|---|---|
| `public/icons/rider-maskable-512.png` | The rider icon filling the whole square | Yes. **Use this one**: Play rounds the corners itself |
| `public/icons/rider-512.png` | The same drawing with its own rounded, see-through corners (15 KB) | Yes in size and format, but Play rounds it a second time |

Both still carry the old cart artwork. Replace them when the new logo arrives in high resolution; the icon can
be changed in Play Console at any time without a new app version.

### Feature graphic (1024 x 500, JPEG or 24-bit PNG without alpha)

File: `android/store-listing/rider/feature-graphic-1024x500.png` (drawn by
`node scripts/make-play-feature-rider.mjs`).

- **Format:** 24-bit PNG without alpha (re-made on 26 Dec 2026; the script now removes the alpha channel), which
  is what Google asks for. Upload the `.png` as it is.
- **Wording to decide:** the picture carries the line "Deliver orders. Earn more. Grow with Merta Deal." It is
  the rider sign-in tagline. "Earn more" is a promise about income; a line that only describes the app, such as
  "The delivery partner app of Merta Deal", is the safer choice for a store picture. Your decision.

## 9. App content answers

Play Console → App content. Every item below must be answered before the app can go to review.

| Item | Answer | Note |
|---|---|---|
| Privacy policy | `https://mertadeal.com/rider-privacy` | Section 5 |
| Ads | **No, my app does not contain ads** | No advertising library; the pages show no ads |
| App access | **All or some functionality is restricted** | Section 6 |
| Content rating | Fill in the questionnaire. Category: the one for utility / productivity / business apps. Violence, sexual content, bad language, drugs, gambling: **No** to all | The questions were not re-read on Google's page (from memory). Answer each one as it is asked. Two that need care: if it asks whether the app **shares the user's location with other users**, answer **Yes** (the customer of an order sees the rider's position during the delivery); if it asks about chat or user-to-user messages, **No** (calls go through the phone's own dialer). Digital purchases: **No** |
| Target audience | **18 and over** only | Delivery partners are adults. Do not tick any younger group: that would bring the rules for children's apps |
| News app | **No** | |
| Health apps | **My app doesn't provide any health features** | |
| Financial features | **My app doesn't provide any financial features** | The app shows a partner their own earnings, payouts and the cash they collected for the shop. That is a record, not a financial product: the app gives no loan, advance, wallet, money transfer, bank account, investment or insurance, and takes no payment. Google's list has no entry that describes it. If the app ever lets partners withdraw money or take an advance, this answer changes |
| Government apps | **No** | The question's wording was not re-read. The app is not made by or for a government |
| Advertising ID | **No** | The app does not use the advertising ID and has no AD_ID permission. (Wording from memory) |
| Data safety | See `rider-data-safety.md` | Section 10 |
| Permissions declaration forms | None expected | No background location, SMS, call log, all-files, gallery, foreground service or full-screen intent permission is in the app. If Play Console shows a declaration form anyway, stop and check which permission triggered it |

## 10. Data safety, in brief

Fill the form from `rider-data-safety.md`. The short version:

- Collects data: **Yes**. Encrypted in transit: **Yes**. Deletion can be requested: **Yes**,
  `https://mertadeal.com/rider-delete-account`.
- Collected: name, email address, user IDs, phone number, other info (vehicle, licence number, last four digits
  of Aadhaar, emergency contact), other financial info (earnings, payouts, cash collected), photos, other
  user-generated content (notes), other actions (delivery activity), device or other IDs (notification address),
  approximate location, precise location.
- Shared: **No** (recommended), with one decision for you about the customer's view of the rider and Google
  Maps. Read part D of that sheet before you tick.
- Not collected: contacts, SMS, call logs, background location, card, bank or UPI details, files, audio,
  browsing history, crash logs, advertising ID.

## 11. After the first upload: the signing certificate

Google re-signs the app with its own key. Until the website knows that key, the Play version of MD Rider opens
with a **browser address bar** at the top.

1. Play Console → the MD Rider app → Setup (or Test and release) → **App signing** (also listed as App
   integrity).
2. Copy the value named **App signing key certificate → SHA-256 certificate fingerprint**. Not the upload key.
3. Hostinger → the website → Environment variables → `ANDROID_CERT_SHA256`: add the new value **after** the ones
   already there, separated by a comma. Do not remove the existing values.
4. Redeploy the website.
5. Check: open https://mertadeal.com/.well-known/assetlinks.json and see that `com.mertadeal.rider` is listed
   with the new fingerprint. Then open the app installed from Play: no address bar.

Each app has its own Play signing key, so the customer app needs the same step with its own value.

## 12. Testing steps for a personal developer account

Google's rule for personal accounts created after 13 November 2023: before the app can be published, run a
**closed test with at least 12 testers who stay opted in for 14 days without a break**. The rule is per app, so
MD Rider needs its own test even after the customer app has done one. The same people can test both.

1. **Finish account checks.** "Create app" stays locked until Google's identity check and the Android phone
   check of the developer account are done.
2. **Create the app:** name from section 1, default language English, App, Free.
3. **Fill in App content** (section 9) and the **store listing** (sections 1 to 5 and 8). The Data safety form
   is required for a closed test too.
4. **Internal testing (optional, same day):** upload the `.aab`, add your own Google account, install, and check
   sign-in, Go online, the location sheet and the address bar (section 11). Nothing here counts toward the
   14 days.
5. **Closed testing:** Test and release → Testing → Closed testing (Play Console's menu names change from
   time to time) → create a track → upload
   `MertaDealRider-1.0.0.aab` → release notes from section 8 → add a testers list of at least 12 Google account
   email addresses (ask more than 12 people, 15 to 20, because a tester who leaves and returns starts again
   from day one) → send for review.
6. When Google approves the test, send every tester the **opt-in link**. Each tester opens it, taps "Become a
   tester" and installs MD Rider from Google Play. They must stay opted in for 14 days. Riders and staff who
   really use the app are the best testers; testers who are not riders can open the app but cannot sign in.
7. After 14 days with 12 or more testers, the Dashboard shows **Apply for production**. Google asks about the
   test (how testers were found, what they did, what feedback came), about the app and about its readiness.
   Answer from what really happened. Google says it usually answers within about a week.
8. Once access is granted: Production → create a release with the same `.aab` (or a newer version code) →
   countries: India → send for review.

## 13. Before you send for review: checklist

| # | Check | State on 26 Dec 2026 |
|---|---|---|
| 1 | `https://mertadeal.com/rider-privacy` opens without sign-in | Not live yet (404) |
| 2 | `https://mertadeal.com/rider-delete-account` opens without sign-in and the request works | Not live yet (404) |
| 3 | `https://mertadeal.com/rider-terms`, `/rider-support`, `/delivery-partner` open | Not live yet (404) |
| 4 | The rider app links to the privacy policy (sign-in screen and Profile) | Built 26 Dec 2026 (both screens); check on the live app after deploy |
| 5 | Profile has the delete-account option (Profile → Account settings → Delete account) | Built 26 Dec 2026; works once database update 0084 is applied |
| 6 | First "Go online" on a fresh phone shows the location sheet before Android's prompt | To be confirmed after deploy |
| 7 | First delivery photo shows the camera sheet | To be confirmed after deploy |
| 8 | Feature graphic without alpha (section 8) | Done 26 Dec 2026 |
| 9 | "Play Review" rider created, offline, details typed into Play Console | Owner |
| 10 | Data safety form filled from `rider-data-safety.md`, sharing decision made | Owner |
| 11 | Retention periods decided and written on the privacy and deletion pages | Owner |
| 12 | After the first upload: Play signing certificate added to `ANDROID_CERT_SHA256` (section 11) | Owner |
| 13 | Real service-role key in Hostinger, if you want alerts to reach a closed app | Owner (optional for review) |
