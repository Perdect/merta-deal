# Google Play policy notes for MD Rider

What Google's own pages said on **26 December 2026**, and how MD Rider (`com.mertadeal.rider`) stands against
each one. Google's rules are given here in plain words, not copied; open the link beside each section for the
exact text. Every point was read on Google's pages that day unless it is marked **"from memory, not
re-read"**. Where a page could only be read in part, that is said too (list at the end).

How to read the checklists: **Met** = true in the code today. **Not met yet** = something must go live first.
**Owner** = only the owner can do it (Play Console, Admin, Hostinger).

Companion sheets: `rider-data-safety.md` (the Data safety form), `rider-listing.md` (everything to paste into
Play Console) and `rider-permissions-audit.md` (written by the permissions work; it is the final word on what
the Android manifest asks for).

---

## 1. User Data policy: privacy policy

Source: https://support.google.com/googleplay/android-developer/answer/10144311 (read 26 Dec 2026; the page was
cut off near its end by the reading tool, the sections used here were read).
Also https://support.google.com/googleplay/android-developer/answer/9859455 (read 26 Dec 2026).

What Google requires:
- Every app needs a privacy policy, even one that collects nothing. The link goes in the Privacy policy field
  in Play Console **and** a link or the text must be **inside the app**.
- The page must be live, public, open from every country, a normal web page (not a PDF), and not editable by
  visitors. No sign-in in front of it.
- It must be clearly called a privacy policy, and must name the developer or the app as shown on the store
  listing (Merta Deal / MD Rider).
- It must contain: who the developer is and a privacy contact; the kinds of personal and sensitive data the app
  accesses, collects, uses and shares, and with whom; how the data is kept safe; and the retention and deletion
  policy.
- The Data safety answers must match what the policy says.

MD Rider vs this policy:

| Point | Status |
|---|---|
| Policy page at `https://mertadeal.com/rider-privacy` | **Not met yet.** The address answered 404 on 26 Dec 2026. It must be live before the app is sent for review |
| Link inside the app | **Not met yet.** No rider screen linked to a privacy page in the committed code. The new permission sheets (`src/components/rider/permission-disclosure.tsx`, in progress) link to `/rider-privacy`; a link on the sign-in screen and under Profile is also needed |
| Names Merta Deal and MD Rider, gives support@mertadeal.com | Check when the page is live |
| Says how long data is kept | **Owner.** No retention period is written in the code (nothing deletes location or delivery records automatically), so the periods must be the owner's decision and must be written on the page |
| Link pasted in Play Console → App content → Privacy policy | **Owner** |

## 2. User Data policy: prominent disclosure and consent

Source: same page as section 1.

What Google requires when an app collects personal or sensitive data (location, camera, photos):
- A disclosure **inside the app**, shown in normal use (not hidden in a menu or in settings), that says what
  data is collected and how it is used or shared. A privacy policy or terms page alone is not enough, and it
  must not be mixed with unrelated text.
- It must come **immediately before** the phone's own permission prompt.
- Consent needs a clear action (a tap on a button or a tick). Leaving the screen, pressing Back, or a message
  that disappears by itself is not consent. Nothing may be collected before the consent.
- Google gives a model sentence of this shape: the app collects (which data) to make (which feature) work, in
  (which situation).
- Google's own examples of what breaks the rule include an app that collects location without a disclosure
  saying which feature uses it, and a permission prompt shown before the disclosure.

MD Rider vs this policy:

| Point | Status |
|---|---|
| Location disclosure before the first location prompt | **Not met yet in the live app.** Being added: `permission-disclosure.tsx` and the check in `src/components/rider/online-toggle.tsx` (it runs before the first Go online). Met once that is deployed |
| Camera / photo disclosure before the first delivery photo | **Not met yet in the live app.** Same file, same status |
| English and Hindi wording | In the same file; check on a phone after deploy |
| The sentences match what the code does | Re-check after deploy against `rider-permissions-audit.md` |

## 3. Account deletion

Sources: https://support.google.com/googleplay/android-developer/answer/13327111 and the User Data policy page
(both read 26 Dec 2026).

What Google requires:
- If an app lets people create an account, it must let them ask for that account to be deleted, **inside the
  app and on a web page**. Google counts an app as allowing account creation when the account can be made in
  the app, and also when the app sends the person to a sign-up path outside the app.
- **In the app:** a path that is easy to find (for example under account settings). A full in-app flow is
  encouraged; a link in the app to the web page is accepted.
- **The web page** must: load without error; make the deletion request easy to find; name the app or the
  developer as on the store listing; and work for someone who has already uninstalled the app (it must not send
  them back to the app). An email address or a request form on the page is accepted.
- **What must be deleted:** the account and the user data tied to it. If a service provider holds some of it,
  delete it there too. Requests should be completed within a reasonably short time, and the user should be
  told what to expect.
- **What may be kept:** data with a legitimate reason to stay, such as security, fraud prevention or legal
  record-keeping, provided users are clearly told what is kept (for example in the privacy policy). An app in
  a regulated field that must keep data longer has to state the period.
- Switching an account off, suspending it or freezing it does not count as deleting it.
- The Data safety form has **Data deletion** questions that every developer must answer; the web link goes
  there. (The exact wording of those questions could not be re-read; see `rider-data-safety.md` part C.)
- Exempt: apps that are permanently private to one organisation and enterprise device management apps.
  MD Rider is a public listing, so it is not exempt.

Does it apply to MD Rider? Riders cannot make an account themselves: staff create it (Admin → Riders → Add
rider, `src/lib/actions/admin-riders.ts:77`). But the app's sign-in screen links to the application form at
`/deliver` (`src/components/auth/staff-login.tsx:170`), which leads to an account. Treat the requirement as
applying. It costs nothing, since the deletion page and the in-app option are being built anyway.

MD Rider vs this policy:

| Point | Status |
|---|---|
| Web page `https://mertadeal.com/rider-delete-account` | **Not met yet** (404 on 26 Dec 2026). Being built |
| In-app option under Profile | **Not met yet.** Being built |
| Page names MD Rider / Merta Deal, works without the app, says what is deleted and what is kept and for how long | Confirm after the feature is live |
| Real deletion, not only "suspended" | Confirm after the feature is live |
| Kept records (deliveries, cash, payouts) are named in the privacy policy with the reason | Confirm when `/rider-privacy` is live |
| URL pasted in Play Console → Data safety → Data deletion | **Owner** |

## 4. Permissions

Sources (all read 26 Dec 2026):
- Permissions policy: https://support.google.com/googleplay/android-developer/answer/9888170
- Background location: https://support.google.com/googleplay/android-developer/answer/9799150
- Android's definitions: https://developer.android.com/develop/sensors-and-location/location/permissions
- Location button (preview): https://support.google.com/googleplay/android-developer/answer/16909972
- Photo and video permissions: https://support.google.com/googleplay/android-developer/answer/14115180
- Foreground services and full-screen intent: https://support.google.com/googleplay/android-developer/answer/13392821
- Notification permission: https://developer.android.com/develop/ui/views/notifications/notification-permission

What the app asks for today (`android/app/src/main/AndroidManifest.xml:5-9`; the built rider manifest of
16 Dec 2026 shows the same four): notifications, approximate location, precise location, internet. No
background location, no camera, no photo or media access, no foreground service, no full-screen intent, no
advertising ID, no SMS, call log or contacts.

### 4a. General rule
Ask only for what a feature promoted on the store listing needs, ask in context, and take the smallest scope
that does the job: approximate before precise, foreground before background.

### 4b. Location
- **Foreground** = the app is open and on the screen, or a foreground service of type `location` is running.
  **Background** = any other time, and it needs the `ACCESS_BACKGROUND_LOCATION` permission.
- The **location declaration form** in Play Console appears for an app whose bundle contains
  `ACCESS_BACKGROUND_LOCATION`. An app with only the two foreground permissions is not asked to fill it in.
  (Google's page lists only background triggers; it does not say in so many words that foreground-only apps
  are exempt.)
- If background access is ever wanted, Google asks for: one core feature that cannot work without it, a short
  video, and a prominent disclosure that uses the word location and says plainly that it is read while the app
  is closed or not in use. Google says rejection is likely when foreground access would do.
- Location may never be asked for only to serve advertising or analytics.
- **Coming on 27 January 2027** (already printed on the policy page): an app that **targets Android 17
  (API 37) or higher** must use Android's location button for one-time location needs, and an app that asks
  for precise location must file a declaration explaining why approximate location or the button is not
  enough. MD Rider targets API 36, so this does not apply to version 1.0.0. It will apply when the target is
  raised to 37. The page does not say how continuous use (a delivery in progress) is treated beyond that
  declaration.

| Point | Status |
|---|---|
| Foreground only | **Met.** No background permission in the manifest. The sender runs only while the screen shows the app (`src/components/rider/use-rider-gps.ts:62`, `:109`, `:115`) and only while the rider is online or holds a delivery (`src/components/rider/rider-shell.tsx:125-126`) |
| Background location declaration | **Not needed** as long as `ACCESS_BACKGROUND_LOCATION` stays out of the manifest |
| Precise location is justified | **Met.** Dispatch to the nearest rider, the route to the door and the customer's live map need it |
| Location not used for ads or analytics | **Met.** No ad or analytics SDK (`android/app/build.gradle:90-91`) |
| Disclosure before the prompt | See section 2 |
| Precise-location declaration (Android 17) | **Later.** Needed when the app targets API 37 |

### 4c. Photos and videos
The policy covers only `READ_MEDIA_IMAGES` and `READ_MEDIA_VIDEO` (broad access to the phone's gallery). An app
may ask for them only when a system picker cannot do the job, and must then file a declaration. The page does
not mention the camera permission.

| Point | Status |
|---|---|
| No gallery permission | **Met.** Neither permission is in the manifest. The delivery photo is taken through the phone's own camera screen (`src/components/rider/delivery-proof.tsx:260`) and the profile photo through the system picker (`src/components/rider/rider-profile.tsx:83`) |
| Declaration | **Not needed** |

### 4d. Camera
There is no Play declaration form for the camera. The camera and photos are personal and sensitive data under
the User Data policy, so the disclosure rule of section 2 applies. The app's manifest has no `CAMERA`
permission: the app is a Trusted Web Activity, so the camera is opened by Chrome and the phone's camera app.
If the manifest is ever given `CAMERA`, the store listing must show the feature that needs it (it does:
delivery photo, label scan).

### 4e. Notifications
Android 13 and later: notifications are off for a newly installed app until the user allows them
(`POST_NOTIFICATIONS`). Android's guidance is to ask in context, when the user can see why. No Play Console
declaration exists for it.

| Point | Status |
|---|---|
| Asked in context | **Met.** The prompt comes from the rider tapping Enable alerts (`src/components/alerts/alert-setup.tsx:147-164`, `src/hooks/use-notifications.ts:95`) |

### 4f. Foreground services and full-screen intent
An app targeting Android 14 or later must declare each foreground service type it uses (description, what
happens if it is interrupted, a video). `USE_FULL_SCREEN_INTENT` is granted automatically only to alarm and
calling apps; others must declare it. An app that uses neither has nothing to declare.

| Point | Status |
|---|---|
| Foreground service declaration | **Not needed.** None in the manifest |
| Full-screen intent declaration | **Not needed.** Not in the manifest |

### 4g. Other restricted permissions
SMS, call log, all-files access, `QUERY_ALL_PACKAGES`, accessibility, install packages, exact alarm, VPN,
Health Connect, body sensors: none is used. The manifest has a narrow `<queries>` entry for browsers and for
`upi:` links (`AndroidManifest.xml:11-21`), which is the targeted form Google asks for; the `upi:` entry is not
needed by the rider app (see `rider-permissions-audit.md`).

## 5. Data safety form

Source: https://support.google.com/googleplay/android-developer/answer/10787469 (read 26 Dec 2026 in three
parts; the page is long and each part was cut off, so the wording of the Data deletion questions was not
seen).

What Google says:
- **Collected** = sent off the phone, by the app, by its libraries, or by a web view the app opens when the
  developer controls what that page does. MD Rider shows mertadeal.com, which the developer controls, so
  everything the rider pages send counts.
- **Not collected:** data handled only on the phone; data processed **ephemerally** (held in memory only for
  the request and then dropped); end-to-end encrypted data nobody but the sender and receiver can read.
- **Shared** = passed to a third party. **Not counted as sharing:**
  - a **service provider** working for the developer; in Google's words it "may only process user data on
    your behalf" (Data safety help page);
  - a transfer for a legal obligation or government request;
  - a transfer that follows a specific action by the user who expects it, or one made after a prominent in-app
    disclosure and consent that meets the User Data policy;
  - data that is fully anonymised.
- For every data type the form asks: collected, shared or both; processed ephemerally; required or optional
  (optional only if every user can decline or skip it); why collected; why shared.
- **Purposes:** App functionality · Analytics · Developer communications · Advertising or marketing · Fraud
  prevention, security, and compliance · Personalization · Account management.
- **Security questions:** is all collected data encrypted in transit (yes only if it is true of all of it);
  is there a way to ask for deletion.
- Optional badges: independent security review (paid, through an authorised lab); a UPI payments badge (needs
  NPCI accreditation).
- The form is required for closed and open testing and production. Only an app that exists on the internal
  testing track alone is exempt.
- The answers must agree with the privacy policy, and the developer is responsible for what the libraries do.

MD Rider vs this policy: the answers are in `rider-data-safety.md`. **Owner** fills in the form.

## 6. App access (sign-in for Google's reviewers)

Sources: https://support.google.com/googleplay/android-developer/answer/15748846 and
https://support.google.com/googleplay/android-developer/answer/9859455 (read 26 Dec 2026).

What Google requires when an app needs sign-in:
- Give the reviewers what they need to sign in and reach every part of the app.
- The details must work at any time, be reusable, and work from any place. If the password stops working the
  app can be rejected.
- If the app normally uses one-time codes or two-step sign-in, give details that do not need them.
- Everything in English. Up to five sets of instructions can be added in Play Console.

| Point | Status |
|---|---|
| A sign-in that needs no SMS code | **Met by design.** Riders sign in with email and password |
| A review account exists | **Owner.** Create "Play Review" in Admin → Riders → Add rider (steps in `rider-listing.md` section 6) |
| Details typed into Play Console | **Owner.** Never write the password in any file |

## 7. Target API level

Source: https://support.google.com/googleplay/android-developer/answer/11926878 (read 26 Dec 2026).

Since 31 August 2026 a new phone app, and every update, must target Android 16 (API level 36) or higher.

| Point | Status |
|---|---|
| Targets API 36 | **Met.** `android/app/build.gradle:31` |

## 8. Testing rule for personal accounts

Source: https://support.google.com/googleplay/android-developer/answer/14151465 (read 26 Dec 2026).

A personal developer account created after 13 November 2023 must run a closed test with at least 12 testers
who stay opted in for 14 days without a break, before it can apply for production. A tester who leaves and
comes back starts the 14 days again. The application then asks about the test, the app and its readiness;
Google says its review of the application usually takes up to a week.

| Point | Status |
|---|---|
| Closed test, 12 testers, 14 days | **Owner.** Steps in `rider-listing.md` section 12 |

## 9. Store listing

Sources (read 26 Dec 2026):
- Text limits: https://support.google.com/googleplay/android-developer/answer/9859152
- Pictures: https://support.google.com/googleplay/android-developer/answer/9866151
- Metadata policy: https://support.google.com/googleplay/android-developer/answer/9898842
- Category and tags: https://support.google.com/googleplay/android-developer/answer/9859673

What Google requires:
- App name 30 characters, short description 80, full description 4,000. A support email is required; a website
  is recommended; a phone number is optional.
- **Icon:** 512 x 512, 32-bit PNG, at most 1024 KB. No ranking, price or Play-programme words.
- **Feature graphic:** 1024 x 500, JPEG or 24-bit PNG without alpha. No device pictures, no store badges, and
  it should not just repeat the icon.
- **Phone screenshots:** 2 to 8, JPEG or 24-bit PNG without alpha, each side 320 to 3,840 px, 9:16 for
  portrait. To be eligible for promotion: at least four at 1080 x 1920 or larger. They must show the real app.
  A tagline may cover at most 20% of the picture. No ranking, award or price words, and no calls to download.
- **Text:** no ranking or price claims, no emojis or repeated special characters in the title, no ALL CAPS
  unless it is the brand, no repeated or unrelated keywords, no anonymous testimonials. Short and plain is
  what Google asks for.
- **Tags:** five at most, and only ones a stranger would see as obviously right.

| Point | Status |
|---|---|
| Name, short and full description within limits and rules | **Met** (`rider-listing.md` sections 1 to 3, with character counts) |
| Icon 512 x 512 | **Met** in size. `public/icons/rider-512.png` has see-through rounded corners; `public/icons/rider-maskable-512.png` is the same drawing filling the whole square, which suits Play better because Play rounds the corners itself. Both still carry the old cart artwork |
| Feature graphic | **Met.** `rider/feature-graphic-1024x500.png` is 1024 x 500, 24-bit PNG without alpha (re-made 26 Dec 2026) |
| Screenshots | **Met** in size and number (six, 1080 x 1920, no alpha). They are the app's own screens with sample orders, drawn on an OpenStreetMap preview map; the live app draws Google's map. Real phone screenshots would match the live app more exactly |

## 10. App content declarations every app must answer

Sources (read 26 Dec 2026):
- App content page: https://support.google.com/googleplay/android-developer/answer/9859455
- Target audience: https://support.google.com/googleplay/android-developer/answer/9867159
- Content ratings: https://support.google.com/googleplay/android-developer/answer/9898843 and
  https://support.google.com/googleplay/android-developer/answer/9859655 (cut off; the list of questions was not seen)
- Financial features: https://support.google.com/googleplay/android-developer/answer/13849271
- Health apps: https://support.google.com/googleplay/android-developer/answer/14738291
- News apps: https://support.google.com/googleplay/android-developer/answer/10523915
- Government information: https://support.google.com/googleplay/android-developer/answer/9514050
- Advertising ID: https://support.google.com/googleplay/android-developer/answer/6048248

What each asks:
- **Ads:** say whether the app contains ads, including ads from libraries and banners for your own products.
- **Target audience:** pick the age groups. Choosing only 18 and over also offers a box that keeps the app
  from users Google has determined to be minors. Including children brings the Families policy.
- **Content rating:** a questionnaire for every app. An app without a rating is removed from the store, and a
  wrong answer can get the app removed or suspended. An email address is asked for (it goes to the rating
  body, IARC).
- **Financial features:** every app must answer, even one with none (there is a choice for that). The list
  covers: personal loans, loan facilitator, payday loans, banking, line of credit, earned wage advances,
  microfinance banking, mobile payments and digital wallets, money transfer, rewards and points, buy now pay
  later, crypto wallet and exchange, NFT, stock trading, crowdfunding and chit funds, credit monitoring,
  financial advice, insurance, other. The page does not say whether showing a worker's own earnings counts;
  nothing on the list describes it.
- **Health apps:** every app must answer; there is a choice for an app with no health features.
- **News apps:** a declaration for news and magazine apps. MD Rider is not one.
- **Government apps:** a declaration has been required since 31 January 2023. The page with the exact
  question was not found; from memory, not re-read: it asks whether the app is made by or for a government.
- **Advertising ID:** the page read covers the manifest permission (`com.google.android.gms.permission.AD_ID`),
  not the Play Console question. From memory, not re-read: Play Console asks apps that target Android 13 or
  later whether the app uses the advertising ID.

MD Rider vs these: the answers are in `rider-listing.md` section 9. **Owner** fills them in.

## 11. Trusted Web Activity

Source: https://developer.chrome.com/docs/android/trusted-web-activity/overview (read 26 Dec 2026).

A Trusted Web Activity shows the developer's own website full screen, drawn by the phone's browser. The app
and the site are expected to belong to the same developer, and that is proved with Digital Asset Links. For
Data safety this means: what the website collects is what the app collects (section 5).

| Point | Status |
|---|---|
| Site and app linked | **Met** for the upload key. **Owner:** after the first upload add Play's app signing certificate to `ANDROID_CERT_SHA256` (`rider-listing.md` section 11), or the Play version shows an address bar |
| HTTPS | **Met.** `http://mertadeal.com/rider/login` answered with a redirect to `https://` on 26 Dec 2026 |

## 12. Google Maps and "sharing"

Source: https://business.safety.google/controllerterms/ (read 26 Dec 2026): Google's Controller-Controller Data
Protection Terms say that each side is an independent controller of the personal data covered. The page read
does not itself list Google Maps Platform among the services covered (the list is on another page that was
not read), so whether Google counts as a service provider for Maps under Play's definition **could not be
settled from Google's pages**. See `rider-data-safety.md` part D for how this affects the Shared answers.

---

## Summary: what MD Rider does not meet yet

| # | Policy point | What fixes it | Who |
|---|---|---|---|
| 1 | Privacy policy live and linked in the app | Built 26 Dec 2026: `/rider-privacy`, linked from the rider sign-in screen and Profile. Needs the website deploy | Deploy, then owner pastes the URL |
| 2 | Prominent disclosure before the location and camera prompts | Built 26 Dec 2026 (English and Hindi). Needs the website deploy, then a check on a freshly installed phone | Deploy |
| 3 | Account deletion on the web and in the app | Built 26 Dec 2026: `/rider-delete-account` and Profile → Account settings → Delete account. Needs database update 0084 and the website deploy | Owner's OK, then owner pastes the URL |
| 4 | Retention periods stated | Owner decides the periods; they go on the privacy and deletion pages | Owner |
| 5 | Feature graphic format | Done 26 Dec 2026 (24-bit PNG without alpha) | Done |
| 6 | Review sign-in | Create the "Play Review" rider, paste the details in Play Console | Owner |
| 7 | 12 testers for 14 days | Run the closed test | Owner |
| 8 | Play app signing certificate | Add it to `ANDROID_CERT_SHA256` after the first upload | Owner |
| 9 | All App content declarations and the Data safety form | Fill in from the two sheets | Owner |

## Pages that could not be read in full

- **Data safety help page** (answer/10787469): read in three parts, each cut off. Not seen: the wording of the
  Data deletion questions (account creation methods, delete-account URL, deleting data without deleting the
  account).
- **User Data policy** (answer/10144311): cut off near the end. The privacy policy, disclosure, account
  deletion and Data safety sections were read.
- **Content rating questionnaire** (answer/9859655): cut off. The category list and the questions were not
  seen.
- **Prepare your app for review** (answer/9859455): the text returned had six sections (privacy policy, ads,
  sign-in details, target audience, permissions declaration, content ratings). Its news, government, financial,
  health and advertising ID parts were read on their own pages instead; no page with the exact Government apps
  question or the Advertising ID question was found.
- **Google Maps controller terms**: `cloud.google.com/maps-platform/terms/maps-controller-terms` redirected to
  `business.safety.google/controllerterms/`, which was read; the list of services it covers was not.
