# Google Play: everything to fill in for the customer app

Checked against the live shop on 16 December 2026. The rider app is not for the store: send riders the APK.

## 1. Store listing (copy and paste)

**App name (30 max):** Merta Deal

**Short description (80 max):**
Grocery, snacks, sweets, cakes and daily needs delivered in Merta City.

**Full description (4000 max):**
Your Daily Kirana, At Better Prices!

Merta Deal is the online kirana shop of Merta City, Rajasthan. Order what your home needs from your phone and our own delivery partners bring it to your door.

What you can order
• Grocery and kitchen: oil, spices and everyday essentials
• Snacks and drinks: chips, namkeen, chocolates, cold drinks, veg pizza and burgers
• Sweets and bakery: mithai and fresh cakes
• Beauty and personal care: soap, face wash, lotion and more

Why Merta Deal
• Local delivery in Merta City, with a 30 minute target on eligible orders
• Prices below MRP on many products, shown clearly before you order
• Pay by UPI QR, or by cash or UPI when your order arrives
• Follow your order on a map once a delivery partner has it
• Safe handover: you give the delivery partner a code only when the order reaches you
• Full cases at wholesale prices for homes, shops and offices

How it works
1. Choose your products.
2. Sign in with your mobile number and the code we send by SMS.
3. Mark your address on the map and place the order.

Merta Deal delivers only inside its delivery areas in Merta City, Rajasthan. The delivery charge and every other charge are shown in your cart before you order.

Customer care: support@mertadeal.com, +91 77280 82707

**Category:** Shopping
**Tags:** Grocery delivery, Online grocery
**Email:** support@mertadeal.com
**Phone:** +91 77280 82707
**Website:** https://mertadeal.com
**Privacy policy:** https://mertadeal.com/privacy
**Countries:** India only
**Price:** Free

## 2. Pictures
- App icon: `play-icon-512.png`
- Feature graphic: `feature-graphic-1024x500.png` (redraw with `node scripts/make-play-feature.mjs`)
- Phone screenshots: all six in `phone-screenshots/` (1080 x 1920, real pages of the live shop)

## 3. App content answers

| Question | Answer |
|---|---|
| Ads | No, the app has no ads |
| Advertising ID | No |
| App access | Some parts need sign-in. See section 4 |
| Target age | 18 and over |
| Content rating | No violence, sexual content, drugs or gambling |
| Can users share content? | Product reviews are shown to others after we approve them |
| Digital purchases | No. Only real goods delivered to an address |
| News, health, government app | No |
| Financial features | None |

**Data safety**

- Does the app collect user data? **Yes**
- Is all data encrypted in transit? **Yes**
- Can users ask for deletion? **Yes:** https://mertadeal.com/delete-account
- Is data shared with other companies? **No.** Read Google's definition on that screen first: service providers
  working for us, and the delivery partner who brings the customer's own order, are normally not counted as sharing.

| Data | Required? | Why |
|---|---|---|
| Name, phone number | Required to order | Account, app functionality |
| Email address | Optional | Account, app functionality |
| Address | Required to order | Delivery |
| Approximate and precise location | Optional: only when the customer taps "use my location" | Delivery area and address |
| User ID | Required | Account |
| Purchase history | Required | Orders, refunds, customer care |
| Other financial info (UPI reference, only if the customer types it) | Optional | Matching the payment |
| Photos (profile photo, photo of an item wanted in bulk) | Optional | App functionality |
| Messages to customer care | Optional | Customer care |
| Reviews | Optional | App functionality |
| Device ID (notification token) | Optional | Order updates |

Not collected: card or bank details, contacts, SMS, call logs, background location.
If Google Analytics is ever switched on (`NEXT_PUBLIC_GA_MEASUREMENT_ID`), add "App interactions, for analytics" here.

## 4. Sign-in for Google's reviewers
Sign-in is by SMS code, which a reviewer cannot receive. The owner sets this up:

1. Supabase → merta-deal → Authentication → Sign In / Providers → Phone → **Test Phone Numbers and OTPs**.
2. Add one number you own and do not use for shopping or staff, with a 6-digit code you choose, written as
   `91` + the 10-digit number, then `=`, then the code. Set an end date a few months ahead.
3. Try it once on mertadeal.com yourself. Then in Play Console → App access, add the number and the code, with this note:

> Browse without signing in. To sign in: Account, enter the mobile number, enter the code given here; no SMS is needed.
> Orders are real and delivered only in Merta City, India. Please stop before "Place order".

Anyone with that number and code can open that account, so never use a staff number or your own shopping number.

## 5. Order of work in Play Console
1. Create the developer account (one-time fee). Google checks your identity.
2. Create app: name Merta Deal, language English (India), App, Free.
3. Fill in sections 1 to 4.
4. Upload `MertaDeal-1.0.2.aab` under Testing → Internal testing. Keep **Play App Signing** on.
5. Setup → App signing: copy the **App signing key certificate SHA-256**. In Hostinger → Environment variables, set
   `ANDROID_CERT_SHA256` to the present value, a comma, then the new one, and redeploy. Without it the Play
   version shows a browser address bar.
6. Personal account: run a closed test with at least 12 people for 14 days without a break, then apply for production.
   Organisation account: check in Play Console whether this applies.
7. Once it is public, set `NEXT_PUBLIC_PLAY_STORE_URL` to
   `https://play.google.com/store/apps/details?id=com.mertadeal.app` in Hostinger and redeploy, so the website's
   app buttons open the store.
