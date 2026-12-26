# Google Play: everything to fill in for the rider app (MD Rider)

Package `com.mertadeal.rider` · upload `android/release/MertaDealRider-1.0.0.aab` · written 26 December 2026.
The app opens https://mertadeal.com/rider, so what riders (and Google's reviewers) see is whatever is live there.
The customer app has its own sheet: `listing.md`.

## 1. Store listing (copy and paste)

**App name (30 max):** MD Rider: Merta Deal Delivery

**Short description (80 max):**
For Merta Deal delivery partners: accept orders, navigate, deliver, earn.

**Full description:**
MD Rider is the app for delivery partners of Merta Deal, the online kirana shop of Merta City, Rajasthan.

What you do in the app
• Go online and receive delivery requests near you
• See the pickup, the delivery area, the cash to collect and your earning before you accept
• Follow the route to the customer on the map
• Complete the delivery with the code the customer gives you
• See today's deliveries, your earnings and the cash to hand over
• Use the app in English or Hindi

Who can use it
Only delivery partners approved by Merta Deal can sign in. To join, apply at https://mertadeal.com/deliver and our team will contact you. Customers should install the "Merta Deal" app instead.

Location
The app uses your phone's location while you are online or on a delivery and the app is open, to offer you nearby orders and to show the customer where their order is. It does not read your location when you are offline or the app is closed.

Help: support@mertadeal.com, +91 88750 20202

**Category:** Business
**Email:** support@mertadeal.com · **Phone:** +91 88750 20202 · **Website:** https://mertadeal.com/deliver
**Privacy policy:** https://mertadeal.com/privacy (section 10 is about delivery partners; it must be live before review)
**Countries:** India only · **Price:** Free

## 2. Pictures
- App icon 512 x 512: `public/icons/rider-512.png` (still the old artwork until a high-resolution logo is sent)
- Feature graphic 1024 x 500: `rider/feature-graphic-1024x500.png` (redraw with `node scripts/make-play-feature-rider.mjs`)
- Phone screenshots: the six in `rider/phone-screenshots/` (1080 x 1920). They are the app's own screens with
  sample orders and names (no real customer), taken from `/dev-preview/rider?state=<key>&shot=1&avatar=1` with a
  headless Chrome at 540 x 960, scale 2. The map in them is OpenStreetMap (the Google map only answers on
  mertadeal.com); the live app draws Google's map. Replace them with phone screenshots if you prefer.

## 3. App content answers

| Question | Answer |
|---|---|
| Ads | No |
| App access | All of the app needs sign-in. See section 4 |
| Target age | 18 and over |
| Content rating | No violence, sexual content, drugs or gambling |
| News, health, government, financial app | No |
| Location permission | Foreground only (precise + approximate). No background location |

**Data safety:** collects data: Yes · encrypted in transit: Yes · deletion on request: Yes
(https://mertadeal.com/delete-account, or by email for partners) · shared with other companies: No (read Google's
definition on that screen first).

| Data | Required? | Why |
|---|---|---|
| Name, phone number, email address | Required | Account |
| Precise and approximate location | Required while online | App functionality (offering orders, live tracking) |
| User ID | Required | Account |
| Photos (profile photo; delivery photo when asked) | Optional / when asked | App functionality |
| Other personal info (vehicle number, licence number, last 4 digits of Aadhaar, emergency contact) | Required to join | Account |
| Financial info (earnings, payouts, cash collected) | Required | App functionality |
| Device ID (notification token) | Optional | Delivery request alerts |

Not collected: contacts, SMS, call logs, background location, card or bank details.

## 4. Sign-in for Google's reviewers
Reviewers cannot use the app without an account. The owner creates one:

1. Admin → Riders → Add rider: a partner named "Play Review" with an email address and a password used nowhere else.
2. Keep that rider **offline** so no real order is offered to it.
3. Play Console → App content → App access → "All or some functionality is restricted" → add the email, the
   password and this note:

> Sign in with the email and password given. This is a staff app for approved delivery partners. The account is
> kept offline: please do not go online, real customer orders would be offered.

Remove or suspend that rider once the app is approved, and add it again before each update is sent for review.

## 5. After the first upload
Play Console → Setup → App signing: copy the **App signing key certificate SHA-256** of this app and add it to
`ANDROID_CERT_SHA256` in Hostinger (comma-separated, keep the values already there), then redeploy. Without it the
Play version of MD Rider shows a browser address bar. Each app has its own Play signing key, so the customer app
needs the same step with its own value.
