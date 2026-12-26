# Google Play Data safety: what to select for MD Rider

App: **MD Rider** (`com.mertadeal.rider`), the delivery partner app of Merta Deal. Written 26 December 2026
from the code in this repository (read only) and from Google's Data safety help page
(https://support.google.com/googleplay/android-developer/answer/10787469, read the same day). The policy
background is in `play-policy-notes.md`.

Where to fill this in: Play Console → the app → **App content** → **Data safety**.

How the app works, in one paragraph: MD Rider is a thin Android shell (a Trusted Web Activity) that shows
`https://mertadeal.com/rider` full screen. The shell itself holds no data and has no advertising, analytics or
crash-reporting library: its only two libraries are Google's browser helper and its location helper
(`android/app/build.gradle:90-91`). Everything is collected by the Merta Deal website the app shows, and
Google's rule is that data collected by web pages the developer controls must be declared as the app's own.

Line numbers are those of the working tree on 26 December 2026; the rider files are being edited, so a number
may move by a few lines. The file and the thing named stay the same.

Words used in the tables:
- **Collected** = it leaves the phone and reaches Merta Deal's servers.
- **Shared** = passed to another company or person for their own use. A company that only works for Merta Deal
  (hosting, database) is a service provider and does not count. See part D: three answers depend on a
  judgment the owner should confirm.
- **Ephemeral** = used for a moment and never stored. Nothing MD Rider collects is ephemeral; everything in the
  Yes rows is stored.
- **UNVERIFIED** = could not be proved from the code. What would settle it is written beside it.

---

## A. The opening questions

| Question in the form | Select | Why |
|---|---|---|
| Does your app collect or share any of the required user data types? | **Yes** | See part B |
| Is all of the user data collected by your app encrypted in transit? | **Yes** | The app only opens `https://` addresses. `http://mertadeal.com/rider/login` answered with a redirect to `https://` on 26 Dec 2026. The location, photo and sign-in calls go to the Supabase project's `https://` address. Android accepts a Trusted Web Activity only for an HTTPS site |
| Do you provide a way for users to request that their data is deleted? | **Yes** | `https://mertadeal.com/rider-delete-account` and an option under Profile. **Confirm after the feature is live** (the page answered 404 on 26 Dec 2026). More in part C |

---

## B. Every data type in the form

Tick **Collected** for each Yes row. For **Shared**, read part D first. "Ephemeral" is **No** for every Yes row.

### Personal info

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes to tick | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Name | **Yes** | No (part D) | No | Required | App functionality, Account management | `supabase/migrations/0001_schema.sql:112` (profile name); `src/lib/actions/admin-riders.ts:87-90` (staff create the account with it); `supabase/migrations/0047_rider_applications.sql:8` (application form) | The customer of an order sees the rider's name: `supabase/migrations/0030_single_operator.sql:1093` |
| Email address | **Yes** | No | No | Required | App functionality, Account management | `src/lib/actions/admin-riders.ts:87` (the sign-in is email + password); `0047_rider_applications.sql:10` | Used to sign in. No marketing email is sent from the code |
| User IDs | **Yes** | No | No | Required | App functionality, Account management | `0001_schema.sql:595-596` (partner id and account id) | Internal account numbers that tie deliveries, earnings and location to the rider |
| Address | **No** | No | – | – | – | `0001_schema.sql:594-614`: the partner record has a city, no home address | The customer's delivery address is shown to the rider, but that is the customer's data, not the rider's |
| Phone number | **Yes** | No (part D) | No | Required | App functionality, Account management | `0001_schema.sql:113`; `src/lib/actions/admin-riders.ts:90`; `0047_rider_applications.sql:9` | Staff and the customer of an order can call the rider: `0030_single_operator.sql:1093` |
| Race and ethnicity | **No** | No | – | – | – | No such field in `0001_schema.sql:109-125`, `:594-614` | |
| Political or religious beliefs | **No** | No | – | – | – | Same | |
| Sexual orientation | **No** | No | – | – | – | Same | |
| Other info | **Yes** | No (part D for the vehicle number) | No | Required | App functionality, Account management, Fraud prevention, security, and compliance | `0001_schema.sql:598-601`, `:611` (vehicle type, vehicle number, driving licence number, last four digits of Aadhaar, emergency contact number); `src/lib/actions/rider.ts:50`, `:80-81` (the rider can edit them in Profile) | Only the **last four digits** of Aadhaar are ever asked for (`src/components/rider/rider-registration.tsx:38`). The customer of an order sees the vehicle type and number (`0030_single_operator.sql:1094`). Also kept here: the language choice, English or Hindi (`src/lib/actions/rider.ts:372`) |

### Financial info

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes to tick | Evidence | Note |
|---|---|---|---|---|---|---|---|
| User payment info | **No** | No | – | – | – | No bank account, card, UPI ID or PAN field exists for a rider: `0001_schema.sql:594-614` and `:109-125`. The bank fields in the schema (`0001_schema.sql:152-156`) belong to the old store table, not to riders | The app takes no payment from the rider and pays nothing through a gateway. A payout is recorded by staff with an amount and a reference number only (`supabase/migrations/0021_otp_handover_rider_payouts.sql:30-44`) |
| Purchase history | **No** | No | – | – | – | The rider screens have no buying step | Shopping is the separate customer app |
| Credit score | **No** | No | – | – | – | Not in the schema | |
| Other financial info | **Yes** | No | No | Required | App functionality | `0021_otp_handover_rider_payouts.sql:30-58` (earning per delivery, payouts: amount, status, reference); `supabase/migrations/0034_scan_stock_packing.sql:361-370` (cash collected from customers, per order); `src/components/rider/earnings-view.tsx:23-33`; `src/components/rider/payout-status.tsx:12-15` | The rider's earnings, payouts and the customer cash they hold for the shop. Created when the rider completes a delivery or taps Cash received / UPI received |

### Health and fitness

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Health info | **No** | No | – | – | – | Not in the schema or the rider screens | |
| Fitness info | **No** | No | – | – | – | Same | |

### Messages

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Emails | **No** | No | – | – | – | The app does not read the phone's email | |
| SMS or MMS | **No** | No | – | – | – | No SMS permission in `android/app/src/main/AndroidManifest.xml:5-9`. The delivery code is typed in by the rider, not read from messages | |
| Other in-app messages | **No** | No | No | n/a | n/a | Profile → Help and support opens `/rider-support`, which has no message box: it gives the phone, WhatsApp and email, and those leave the app (`src/components/rider/rider-profile.tsx`, `src/app/(shop)/rider-support/page.tsx`) | Changed 26 Dec 2026: the Profile row used to open the shop's customer-care page, where a message could be typed. If a message box is ever added to the rider app, this becomes Yes |

### Photos and videos

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes to tick | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Photos | **Yes** | No (part D) | No | **Required** (see note) | App functionality, Fraud prevention, security, and compliance | Delivery photo: `src/components/rider/delivery-proof.tsx:260` (camera), `:84-108` (redrawn at most 1600 px, which removes the file's GPS position, phone model and time), `:203` (upload); private storage, `supabase/migrations/0074_delivery_proof.sql:256`, readable only by staff, the order's customer and the rider on that delivery (`:261-263`). Profile photo: `src/components/rider/rider-profile.tsx:65`, `:83` | Two photos: the picture of the delivered order, and the rider's optional profile photo. The delivery photo is compulsory only while the shop's setting `delivery_photo_required` is on (it was created off: `0074_delivery_proof.sql:17`). Google lets a type be called optional only if every user can skip it, so select **Required**. The profile photo is stored in a public folder (`supabase/migrations/0005_storage.sql:15`, `:20`): anyone who has its web address can open it, and the customer of an order sees it |
| Videos | **No** | No | – | – | – | No video is recorded or uploaded. The label scanner shows the camera on screen and reads the code on the phone; no picture or video leaves the phone (`src/lib/scan/use-scanner.ts:79-81`, `src/components/rider/pickup-scan.tsx:40`) | |

### Audio files

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Voice or sound recordings | **No** | No | – | – | – | The camera is opened with sound off (`src/lib/scan/use-scanner.ts:80`); no microphone permission | The spoken turn directions are played by the phone, nothing is recorded |
| Music files | **No** | No | – | – | – | – | |
| Other audio files | **No** | No | – | – | – | – | |

### Files and docs

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Files and docs | **No** | No | – | – | – | Licence and Aadhaar details are typed as numbers; no document is uploaded (`src/components/rider/rider-registration.tsx:36-39`) | |

### Calendar

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Calendar events | **No** | No | – | – | – | No calendar permission | |

### Contacts

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Contacts | **No** | No | – | – | – | No contacts permission. The emergency contact is one number the rider types (declared under Other info) | |

### App activity

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes to tick | Evidence | Note |
|---|---|---|---|---|---|---|---|
| App interactions | **No** | No | – | – | – | No analytics library in the Android shell (`android/app/build.gradle:90-91`). The website loads Google Analytics only when `NEXT_PUBLIC_GA_MEASUREMENT_ID` is set (`src/components/shared/analytics.tsx:5-6`, mounted on every page at `src/app/layout.tsx:49`). The live sign-in page had no analytics tag on 26 Dec 2026 | **If that setting is ever added in Hostinger, this becomes Yes** (purpose Analytics), and Device or other IDs gains the purpose Analytics too |
| In-app search history | **No** | No | – | – | – | The rider screens have no search | |
| Installed apps | **No** | No | – | – | – | The manifest only lets the shell find a browser and UPI apps on the phone (`AndroidManifest.xml:11-21`); nothing about them is sent anywhere | |
| Other user-generated content | **Yes** | No | No | Optional | App functionality | The note a rider may write with "Can't deliver" (`src/lib/actions/rider.ts:411-415`) and the note on the application form (`0047_rider_applications.sql:16`) | Free text the rider chooses to write |
| Other actions | **Yes** | No | No | Required | App functionality, Fraud prevention, security, and compliance | Online / offline state and the time the app was last seen (`0001_schema.sql:603`, `supabase/migrations/0050_dispatch_reliability.sql:23`); each request accepted, declined or timed out, and each delivery step, with times (`0001_schema.sql:617-637`); wrong delivery-code tries (`supabase/migrations/0063_delivery_otp_v2.sql:119`, `:570`) | The record of what the rider did on each delivery |

### Web browsing

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Web browsing history | **No** | No | – | – | – | The app shows only mertadeal.com and does not read the browser's history | |

### App info and performance

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Crash logs | **No** | No | – | – | – | No crash-reporting library: `android/app/build.gradle:90-91`; no Sentry, Firebase, Datadog or similar anywhere in `src` or `package.json` | |
| Diagnostics | **No** | No | – | – | – | Same | **UNVERIFIED:** Hostinger and Supabase keep ordinary server logs (IP address, browser type) that the code does not control. Settled by their dashboards. These logs are normal for any website and are not usually declared |
| Other app performance data | **No** | No | – | – | – | Same | |

### Device or other IDs

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes to tick | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Device or other IDs | **Yes** | No | No | Optional | App functionality | The notification address of this phone's browser, its two keys and the browser's description: `0001_schema.sql:703-711`; saved only after the rider taps Enable alerts: `src/components/alerts/alert-setup.tsx:147-164`, `src/hooks/use-notifications.ts:95-106`, `src/lib/actions/account.ts:98-102` | Used only to send delivery request alerts. No advertising ID is read (the manifest has no AD_ID permission) |

### Location

| Data type | Collected | Shared | Ephemeral? | Required or optional | Purposes to tick | Evidence | Note |
|---|---|---|---|---|---|---|---|
| Approximate location | **Yes** | No (part D) | No | Required | App functionality | The app asks for both location permissions (`AndroidManifest.xml:7-8`). If the rider allows only approximate location, or the phone only has a rough fix, that is what is sent (`src/components/rider/use-rider-gps.ts:14-16`, `:57-58`) | |
| Precise location | **Yes** | No (part D) | No | Required | App functionality | High-accuracy GPS (`use-rider-gps.ts:107`), sent at most every 5 seconds or 20 metres and again every 20 seconds when standing still (`:9-10`, `:34`, `:70`); only while the rider is online or holds a delivery (`src/components/rider/rider-shell.tsx:125-126`) and only while the app is on the screen (`use-rider-gps.ts:62`, `:109`, `:115`); it stops when the rider goes offline with no delivery (`:125-127`). Stored as the rider's latest position and, during a delivery, as that delivery's path: `supabase/migrations/0002_functions.sql:1085-1088`, `0001_schema.sql:643-653`. Read by staff, and by the order's customer only while the delivery is in progress: `supabase/migrations/0079_delivery_hardening.sql:337-347` | A rider cannot go online without a location fix (`src/components/rider/online-toggle.tsx:49-62`), so it is Required. **No background location:** nothing is read when the app is closed or the screen is off. If saved delivery paths are used to settle disputes or check riders, also tick Fraud prevention, security, and compliance |

---

## C. Data deletion questions

The wording below is **from memory, not re-read** (Google's help page was cut off before this part). Read the
choices on the screen and pick the one that matches.

| Question (as remembered) | Select | Why |
|---|---|---|
| Which ways of creating an account does the app support? | The choice for **username and password** | Riders sign in with an email address and a password. Staff create the account, but the sign-in screen links to the application form (`src/components/auth/staff-login.tsx:170`), and Google counts sending people to a sign-up path outside the app as account creation. Do not pick "my app does not allow account creation": that would hide the deletion link |
| Delete account URL | `https://mertadeal.com/rider-delete-account` | **Confirm after the feature is live** |
| Can users ask for some of their data to be deleted without deleting the account? | **No**, unless the deletion page offers it | The code has no partial-deletion request today. A rider can replace the profile photo and edit vehicle details in Profile, which is editing, not a deletion request. **Confirm after the feature is live** |

What is known about deletion, and nothing more: a rider can ask on the public page or under Profile; staff
verify the request; personal data is erased; delivery and payment records are kept. The privacy policy must say
what is kept and why. **Confirm every sentence against the live page before submitting.**

Do **not** claim that data is deleted automatically within 90 days: nothing in the code deletes location or
delivery records on a timer.

---

## D. "Shared": the three answers that rest on a judgment

Google does not count these as sharing: a service provider that only works for the developer; a transfer that
follows the user's own action and that the user expects; a transfer made after a prominent in-app disclosure
and consent; fully anonymous data.

Who receives rider data, from the code:

| Receiver | What it gets | Counts as sharing? | Evidence |
|---|---|---|---|
| Supabase (database, sign-in, file storage) | Everything in part B | No: service provider | `src/lib/supabase/*`, all `supabase/migrations` |
| Hostinger (website hosting) | The requests that pass through the website | No: service provider | `CLAUDE.md`, hosting entry |
| The phone's notification service (Google for Chrome on Android) | The alert for a delivery request: a title, the order number and a link | No: service provider, delivering the developer's own message | `src/lib/notifications/providers/push.ts:38`, `:45` |
| SMS panel (Parken) | Nothing about riders today. Rider SMS alerts exist in code but are not switched on (migration 0058 is not applied) | No. If switched on: the rider's mobile number, as a service provider | `src/lib/notifications/rider-alerts.ts:63-65` |
| **The customer of the order being delivered** | Rider's name, phone number, photo, vehicle type and number, rating, and live location until delivery | **Judgment 1** | `0030_single_operator.sql:1072-1073`, `:1093-1094`; `0079_delivery_hardening.sql:337-347` |
| **Google Maps Platform** | The rider's position and the customer's map pin, to work out the road route. No name or account number is sent with them. The map itself is also loaded from Google by the rider's browser | **Judgment 2** | `src/app/api/maps/eta/route.ts:29-34`; `src/components/rider/rider-navigation.tsx:106` |
| Google Maps app (only when the rider picks it from the Navigate menu) | The destination, opened in the other app by the rider | No: the rider's own action | `src/components/rider/rider-utils.ts:76` |
| Razorpay, advertising networks, data brokers | Nothing. Not used by the rider app | No | `android/app/build.gradle:90-91`; no such call in `src/components/rider` |
| OpenStreetMap | Nothing in the live rider app. The OpenStreetMap map is drawn only on the development preview screens | No | `src/components/rider/preview-map.tsx:78` |

**Judgment 1: the customer sees the rider.** Recommended answer: **not shared**. The rider accepts the order
knowing the customer will see who is coming and where they are, which is Google's "user's own action that the
user expects" case, and the new location sheet tells the rider so before any location is read
(`src/components/rider/permission-disclosure.tsx`, in progress). This holds only once that sheet and the rider
privacy policy are live.

**Judgment 2: Google Maps.** Recommended answer: **not shared**, on two grounds: Google Maps is used to give
the app's own map and route, and the location sheet names Google Maps to the rider before consent. The weak
point: Google's general terms describe Google as an independent controller for some services, and it could not
be confirmed whether that covers Maps (`play-policy-notes.md` section 12).

**Judgment 3: the careful alternative.** If the owner prefers to declare more rather than less, or if the app
is submitted before the location sheet is live, tick **Shared** as well for: Approximate location, Precise
location, Name, Phone number, Photos and Other info, each with the purpose **App functionality**. Declaring
more than is needed is not a policy problem; declaring less is. The store page would then say the app may
share these with third parties.

Whichever is chosen, the rider privacy policy must say the same thing.

---

## E. The remaining form answers

| Item | Select |
|---|---|
| Independent security review | Leave unticked. None has been done |
| UPI payments badge | Do not opt in. It needs NPCI accreditation and the app does not process payments |
| Families / children | Not applicable. The app is for adults (see `rider-listing.md` section 9) |

---

## F. Summary of the Yes rows

Collected: **Name, Email address, User IDs, Phone number, Other info, Other financial info, Photos, Other
user-generated content, Other actions, Device or other IDs, Approximate location, Precise location**.

Optional: Other user-generated content, Device or other IDs. Everything else Required.

Not collected: Address, the three sensitive personal categories, User payment info, Purchase history, Credit
score, Health, Fitness, Emails, SMS, Videos, all Audio, Files and docs, Calendar, Contacts, App interactions,
In-app search history, Installed apps, Web browsing history, Crash logs, Diagnostics, Other app performance
data.

Shared: none (recommended), subject to part D.

---

## G. Cannot be verified from the code: needs the owner

1. **Shared or not** for the customer's view of the rider and for Google Maps (part D). The owner chooses
   between the recommended answer and the careful alternative.
2. **Google Analytics.** Not on the live sign-in page on 26 Dec 2026. Settled by Hostinger → Environment
   variables: if `NEXT_PUBLIC_GA_MEASUREMENT_ID` is present, App interactions becomes Yes (Analytics).
3. **Is the delivery photo switched on in production?** Admin → Settings → `delivery_photo_required`. The
   answer in this sheet (Photos: Required) is right either way.
4. **Rider SMS alerts.** Migration 0058 is not applied, so no rider number goes to the SMS panel. If it is
   applied later, nothing in this form changes (a service provider), but the privacy policy should name it.
5. **Server logs** kept by Hostinger and Supabase (IP address, browser type, how long). Settled by their
   dashboards and terms. Needed for the privacy policy, not for a tick in this form.
6. **How long each kind of data is kept.** The code sets no period and deletes nothing on a timer (rider
   positions, delivery paths, photos, earnings, notifications). The owner must decide and publish the periods.
7. **The deletion feature** (part C): the page address, what is erased, what is kept, how long a request
   takes, and whether part of the data can be deleted without closing the account. Confirm after it is live.
8. **The rider support page:** settled on 26 Dec 2026. It has no message box, so Other in-app messages is No.
9. **How riders are paid.** The app records only the amount, the status and a reference number. If a rider's
   bank account or UPI ID is kept anywhere else (a notebook, WhatsApp), that is outside the app and outside
   this form, but the privacy policy should not say the opposite.
10. **People who applied but were never given an account** (name, mobile, email, vehicle, licence, last four of
    Aadhaar, emergency contact in `rider_applications`). Confirm the deletion page covers them too.
11. **The rider app can open shop pages.** The shell is verified for the whole of mertadeal.com, and the rider
    sign-in and Profile screens link to shop pages (`/deliver`, and the rider information pages `/rider-support`, `/rider-privacy`, `/rider-terms`). This sheet declares the
    rider functions only, because the app opens on `/rider`, only `/rider` links open it
    (`android/app/src/rider/AndroidManifest.xml:5-11`) and customers have their own app. If the owner wants the
    widest possible declaration, add the customer app's rows (Address, Purchase history) as Optional.
12. **The exact wording of the Data deletion questions** (part C) was not re-read on Google's page. Check it on
    the screen.
13. **Permissions.** This sheet describes the manifest as it stood on 26 Dec 2026 (notifications, approximate
    and precise location, internet). `android/store-listing/rider-permissions-audit.md` is the final word; if
    it adds or removes a permission, re-read the Location and Photos rows.
