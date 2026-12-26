# MD Rider (`com.mertadeal.rider`): permissions audit

Audited 26 Dec 2026 from the source in this repository: the Android wrapper (`android/`), the manifest the last
build really merged (`android/app/build/intermediates/merged_manifests/riderRelease/…/AndroidManifest.xml`, built
16 Dec 2026, the same build as `release/MertaDealRider-1.0.0.aab`), the two helper libraries as cached by Gradle
(`androidbrowserhelper` 2.7.4, `locationdelegation` 1.1.2: their own manifests and class lists were read), and
every use of a sensitive browser API under `src/` and `public/`. Nothing was rebuilt.

## What the app is, in permission terms

MD Rider is a Trusted Web Activity: a 0.8 MB shell that opens `https://mertadeal.com/rider` full screen in the
phone's Chrome. `compileSdk` 36, `targetSdk` 36, `minSdk` 24 (`android/app/build.gradle:27-31`). The shell holds no
screens of its own. Its native code is two small classes: `LauncherActivity` (opens the site, locks portrait) and
`DelegationService` (receives the two things Chrome hands to the app: web push notifications and the location
permission). Everything else, camera included, is done by the web page inside Chrome, under Chrome's own
permissions.

There are two layers of permission, and Play's forms ask about the first only:

1. **The app's own Android permissions** (what the Play listing shows and what the system dialog names "MD Rider").
2. **Chrome's permissions** for the page (a Chrome dialog, or an Android dialog that names Chrome).

## Permissions declared (rider flavor, as merged)

`android/app/src/rider/AndroidManifest.xml` declares none of its own (only the `/rider` link filter); all four
come from `android/app/src/main/AndroidManifest.xml`, shared with the customer app.

| Permission | Where declared | What really needs it (file:line) | Prompt the rider sees | Verdict |
|---|---|---|---|---|
| `ACCESS_FINE_LOCATION` | `main/AndroidManifest.xml:8`; also declared by the `locationdelegation` library's own manifest | Rider GPS: `src/components/rider/use-rider-gps.ts:107` (`watchPosition`, high accuracy, while online or on a delivery) and `:160` (`getCurrentPosition`, one fix to go online, called from `online-toggle.tsx:62`). Chrome passes the request to the app through `DelegationService.java:13` (`LocationDelegationExtraCommandHandler`) | **Android runtime dialog naming MD Rider**: "While using the app / Only this time / Don't allow", with the Precise / Approximate choice on Android 12+. There is no "Allow all the time" choice, because background location is not declared. From 26 Dec 2026 the in-app disclosure comes first (see below) | **Keep.** Core feature: nearby orders, turn-by-turn route, live tracking |
| `ACCESS_COARSE_LOCATION` | `main/AndroidManifest.xml:7`; also the library's manifest | Same code. Android 12+ refuses a request for fine location that does not also name coarse, and it is what the rider gets after choosing "Approximate" | Same dialog | **Keep.** Required companion of fine location |
| `ACCESS_BACKGROUND_LOCATION` | **Not declared** (source, library manifests and merged manifest all checked) | Nothing | None | **Correctly absent** |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, any `<service android:foregroundServiceType>` | **Not declared**. The only service is `DelegationService` (`main/AndroidManifest.xml:90-99`), a bound service Chrome connects to; it is not a foreground service and shows no ongoing notification | Nothing | None | **Correctly absent** |
| `POST_NOTIFICATIONS` | `main/AndroidManifest.xml:5` | Delivery-request alerts by web push: `src/hooks/use-notifications.ts:95` (`Notification.requestPermission()`), `:103` (`pushManager.subscribe`), shown by `public/sw.js:105`. Chrome delegates the notification to the app (`NotificationPermissionRequestActivity`, `main/AndroidManifest.xml:74-76`), so it appears as "MD Rider" | **Android 13+ runtime dialog naming MD Rider**, only after the rider taps **Enable alerts** (`src/components/alerts/alert-setup.tsx:147-164`; nothing asks on page load). Android 12 and older: no dialog | **Keep.** Without it a request cannot reach a rider whose app is closed |
| `INTERNET` | `main/AndroidManifest.xml:9` | The WebView fallback (`FALLBACK_STRATEGY = webview`, `main/AndroidManifest.xml:59`, `WebViewFallbackActivity`) on a phone with no TWA-capable browser. Chrome itself needs nothing from the app | None (normal permission) | **Keep** |
| `com.mertadeal.rider.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | Added by the build (androidx.core), `signature` level, visible only in the merged manifest | AndroidX internals | None | **Keep** (not a user permission, not shown on Play) |
| `CAMERA` | **Not declared** | The app never opens the camera itself. See "Camera" below | Chrome's prompts only | **Correctly absent** |
| `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO` / `READ_MEDIA_VISUAL_USER_SELECTED` / `READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` | **Not declared** | The profile photo (`src/components/rider/rider-profile.tsx:83`, a plain file input) opens Android's photo picker or Chrome's chooser, which hand over only the one picture chosen | None for the app | **Correctly absent** |
| `RECORD_AUDIO`, `READ_CONTACTS`, `READ_PHONE_STATE`, `READ_SMS` / `RECEIVE_SMS`, `BLUETOOTH*`, `NFC`, `WAKE_LOCK`, `VIBRATE`, `SYSTEM_ALERT_WINDOW`, `QUERY_ALL_PACKAGES`, `AD_ID` | **Not declared** | Nothing in the shell. The web page's screen wake lock (`use-rider-gps.ts:140`, only during an active delivery) and vibration (`src/lib/haptics.ts:52`, `src/lib/alerts/ringtone.ts:149`, `src/components/rider/offer-alert.tsx:52`) are browser features that need no app permission and show no prompt. No Bluetooth, NFC, contacts, microphone or SMS-reading code exists anywhere in `src/` (the delivery-code boxes use `autocomplete="one-time-code"`, `src/components/rider/delivery-otp-step.tsx:525`, which is the keyboard's own suggestion, not SMS access; there is no WebOTP call) | None | **Correctly absent** |

Other manifest entries, not permissions: `<queries>` for Custom Tabs (needed to find Chrome), for `upi://` (the
customer app's checkout; unused by the rider app, harmless, declares no permission) and for `https` links (from
the helper library); `android:allowBackup="true"` (the shell stores only its own small preferences).

**Nothing unnecessary is declared for the rider flavor.** Every declared permission is used by rider code.

## Does the app use background location? No

Evidence, strongest first:

1. **The manifest cannot.** No `ACCESS_BACKGROUND_LOCATION` and no foreground service in the source manifests,
   in either helper library's manifest, or in the merged rider manifest. On Android 10 and later an app (and
   Chrome, which holds no background location either) without them receives no location once it is not in use,
   and the system dialog offers no "Allow all the time".
2. **The page asks only when the rider is working.** The GPS sender runs only while
   `gpsOn = status active && (online || active delivery)` (`src/components/rider/rider-shell.tsx:125-126`). It is
   the only caller of `record_rider_location` in the code base (`use-rider-gps.ts:70`); the one other place a
   rider position is sent is the Go online tap itself (`online-toggle.tsx:62-63`).
3. **The page sends only while it is on screen.** `use-rider-gps.ts:62` drops any send while
   `document.visibilityState !== "visible"` (added 26 Dec 2026 so this is the code's own rule in every browser);
   the 20-second re-send of the last fix has the same test (`:115`); the watch is restarted when the app comes
   back (`:109`). Chrome also stops delivering positions to a page that is not visible (browser behaviour, not
   verified from this repository).
4. **Nothing runs when the app is closed.** The service worker (`public/sw.js`) listens only for `fetch`, `push`,
   `notificationclick` and `pushsubscriptionchange` (`:61`, `:105`, `:124`, `:150`): no Background Sync, no
   Periodic Sync, and a service worker has no location API. A push notification shows a message; it reads no
   location.
5. The location-delegation library only starts and stops updates on Chrome's command (`START_LOCATION` /
   `STOP_LOCATION` in `LocationDelegationExtraCommandHandler`); it schedules nothing of its own.

So the Play Console answers are: **Location permissions: foreground only; background location: not used; no
foreground service declaration needed.** `rider-listing.md` already says the same.

One nuance for honesty: on a phone without Chrome the app falls back to a plain WebView
(`WebViewFallbackActivity`). The library's WebView client implements neither the location prompt nor the file
chooser (class inspected: only full-screen video is handled), so in that fallback location, the delivery photo
and the label scan do not work at all. The rider needs Chrome, as `ANDROID.md` already says.

## Camera

| Use | Code | How the camera is reached | Prompt | Leaves the phone? |
|---|---|---|---|---|
| Delivery photo (0074) | `src/components/rider/delivery-proof.tsx:260` `<input type="file" accept="image/*" capture="environment">` | Chrome starts the phone's **camera app** and receives the one picture taken | The app (MD Rider) has no camera permission and shows none. **Chrome** may show Android's "Allow Chrome to take pictures and record video?" the first time Chrome uses the camera on that phone (Chrome declares CAMERA itself, so Android makes it ask before it may start the camera app) | Yes: redrawn on a canvas at most 1600 px (`:84-108`, which drops the file's EXIF: GPS position, phone model, time), then uploaded to the private `delivery-proofs` bucket (`:203`). Readable by shop staff, that order's customer and the rider on that delivery |
| Label scan at pickup (optional; `handover_requires_scan` is off) | `src/components/rider/pickup-scan.tsx:40` → `src/lib/scan/use-scanner.ts:79` (`getUserMedia`, video only, no audio) | Live camera inside the page, only after the rider taps Scan | **Chrome's** site prompt "mertadeal.com wants to use your camera" (plus Chrome's Android camera dialog the first time) | No. Frames are decoded on the phone (`BarcodeDetector` or ZXing); only the decoded code text is sent |
| Profile photo | `src/components/rider/rider-profile.tsx:83` (file input, no `capture`) | Android photo picker / Chrome's chooser (which may offer the camera) | As for the delivery photo if the camera is chosen; none for the picker | Yes: made 512 px, uploaded to the public `avatars` bucket; shown to the customer on tracking and to staff |

Verdict: **CAMERA is not declared and must not be added.** The Play listing therefore shows no camera permission
for MD Rider; the Data safety form still has to list photos as collected (delivery photo, profile photo), which
`rider-listing.md` does.

## Notifications

`AlertSetup` asks only on the rider's own tap. The rider wording (dictionary keys `alertSetup.*`, EN and HI)
already says what the alerts are for and what the tap does: button "Enable alerts", "Tap Enable and choose Allow
when the phone asks. Until then a request reaches you only while the app is open on screen.", and once on "This
phone gets a notification for a delivery request even when the app is closed." **No wording change was needed;
`alert-setup.tsx` was not edited.** Notifications are not "personal and sensitive data" under the User Data
policy, so no separate disclosure sheet was added.

## Prominent disclosure added (26 Dec 2026)

Code: `src/components/rider/permission-disclosure.tsx` (EN and HI text inside the file). Preview without any real
permission request: `/dev-preview/rider-permissions` (development only).

**Location**, shown before the phone can be asked for location the first time on a phone:

- on the first **Go online** tap (`online-toggle.tsx:49`, before `getCurrentFix()` at `:62`), and
- when the app opens for a rider who is already online or holds a delivery on a phone that has not agreed
  (`use-rider-gps.ts:38-43`: no watch is started, so no prompt can appear, until the rider agrees).

It is skipped when this phone has already agreed (`localStorage` key `md-rider-consent-location`, value
`{"v":1,"at":…}`; raise `LOCATION_CONSENT_VERSION` when the text changes and every phone is asked again) or when
the browser reports location as already **granted** (then no prompt can appear: the rider allowed it before this
build). It is shown for `prompt`, for `denied` and when the browser cannot tell. **Agree and continue** records
the consent and the real permission prompt follows; **Not now** (also the cross and the phone's Back) keeps the
rider offline with "Location is needed to receive orders. You are still offline." A rider who was already online
when the app opened stays as the server has them, sees "Location is off on this phone" with a Turn on button, and
no location is read.

**Camera**, one small sheet before the first delivery photo on a phone (`delivery-proof.tsx:146`, key
`md-rider-consent-camera`). Added because a camera permission dialog can appear (Chrome's) and the photo is sent
off the phone. The label scan has no sheet of its own: nothing it sees leaves the phone, and it runs only on the
rider's Scan tap.

Each sentence in the sheets and the code behind it:

| The sheet says | Code |
|---|---|
| Precise location is collected | `use-rider-gps.ts:107`, `:160` (`enableHighAccuracy: true`) |
| Only while online or on a delivery, and the app is open on screen; not in the background or when closed | "Does the app use background location?" above |
| Stops when you go offline with no delivery in hand | `rider-shell.tsx:125` |
| To offer nearby orders, show the route, show where the delivery is | `auto_dispatch` (nearest rider), `rider-navigation.tsx:106`, `order_tracking` / `OrderLiveMap` |
| The path of each delivery is saved with that order | `record_rider_location` inserts into `delivery_locations` for each accepted / picked-up delivery (`supabase/migrations/0002_functions.sql`) |
| Shop staff see it; a customer only while you are bringing their order | `can_view_rider`, `can_view_rider_locations` (`supabase/migrations/0079_delivery_hardening.sql:330-347`) |
| Your position is sent to Google Maps to work out the road route | `src/app/api/maps/eta/route.ts:29-33` (Google Routes API, origin = the rider's fix) |
| Photo: staff and that order's customer can see it; hidden file details are removed first | `delivery-proof.tsx:84-108`, `:203`; storage rules of 0074 |

## Manifest changes made

**None.** No declared permission is unused by the rider flavor, and the absent ones (background location,
foreground service, camera, media, storage) are correctly absent.

**The rider AAB does not need to be rebuilt because of this audit.** `release/MertaDealRider-1.0.0.aab` already
carries exactly the four permissions in the table. The disclosure sheets are part of the website and reach the
app with the next website deploy.

## For the owner to know

1. **Deploy the website before sending the app for review**, so the reviewer's first Go online shows the
   disclosure. `/rider-privacy` must be live too: both sheets link to it.
2. Optional, not done (would need a rebuild and a version bump, and changes nothing a user or Play sees): drop
   the `upi://` `<queries>` entry from the rider flavor with a `tools:node="remove"` override.
3. A rider who already allowed location before this change is not shown the location sheet (the phone reports
   "granted"). If you want every existing rider to read it once, say so: it is a one-line change.
4. "Not now" for a rider who is already online when the app opens does not take them offline (a delivery in hand
   cannot be dropped, and the app never changes availability by itself). They stay online without GPS, exactly
   as a rider who blocks location in the phone's settings does today, and Admin → Riders shows "No GPS".
5. With two orders in hand, customer B's tracking trail includes the ride to customer A (known, in CLAUDE.md
   0079). The sheet's "only while you are bringing their order" is true of B's order being with the rider; the
   privacy policy may want to say it in so many words.
6. Data safety: location is **shared** with Google (Routes API / Maps) for route calculation. If the form in
   `rider-listing.md` lists location as collected only, check whether Google's "service provider" exemption is
   the answer you want to rely on there.
