import type { FaqItem } from "@/components/account/faq";
import { site } from "@/config/site";

/**
 * Questions and answers for the public MD Rider pages. Every answer describes what the app does today
 * (see the rider components and the migrations it calls); none states a pay figure, a payout date or a
 * time limit, because those are settings or arrangements, not facts of the app. Plain strings, so the
 * same list feeds the accordion and the page's FAQ structured data.
 */
export const RIDER_LANDING_FAQS: FaqItem[] = [
  { id: "who", q: "Who can use MD Rider?", a: `Only delivery partners approved by ${site.name}. Send your details on the Apply page, our team calls you to check them, and then we create your sign-in. Customers should use the ${site.name} shopping app or website instead.` },
  { id: "signin", q: "How do I sign in?", a: `With the email address and password ${site.name} creates for you when you join. There is no sign-up inside the app.` },
  { id: "cost", q: "Does the app cost anything?", a: "No. MD Rider is free to install and use." },
  { id: "earning", q: "How do I know what I will earn for a delivery?", a: "Every delivery request shows your earning before you accept it. The amount on the request you accept is the amount recorded for that delivery. The Earnings tab lists each completed delivery and each payout." },
  { id: "location", q: "When does the app use my location?", a: "Only while you are online or on a delivery, and only while the app is open on your screen. It is used to offer you nearby orders and to show the customer and our staff where the order is. The app does not read your location when you are offline, when it is closed or when it is in the background." },
  { id: "language", q: "Which languages does it have?", a: "English and Hindi. You can switch in the Profile tab." },
  { id: "phones", q: "Which phones does it work on?", a: "A smartphone with internet and location (GPS). The app also opens in the phone's browser at mertadeal.com/rider and can be added to the home screen from there." },
  { id: "leave", q: "How do I stop and delete my account?", a: "Finish or hand back any delivery, hand over any cash you hold, then send a request on the Delete account page. You do not need the app or a sign-in to ask." },
];

export const RIDER_SUPPORT_FAQS: FaqItem[] = [
  { id: "forgot", q: "I forgot my password. What do I do?", a: `On the rider sign-in page tap "Forgot your password?", enter the email you sign in with and tap "Email me a reset link". Open the link in that email and choose a new password. If you cannot open that email, call ${site.supportPhone} and an admin resets it for you.` },
  { id: "not-partner", q: "It says my account is not a delivery partner.", a: `You are signed in with a different account. Sign in with the email ${site.name} gave you for deliveries. Signing in to the shop with your mobile number and OTP is a separate customer account.` },
  { id: "no-requests", q: "I am online but no requests come.", a: "Check that the Online switch is on, that location is allowed and that the top bar shows no location or internet warning. Requests ring only while the app is open on the screen or the phone is allowed to show its notifications, so keep the app open, or turn on alerts in the Profile tab (tap Enable and allow notifications). Requests also stop while you are finishing your current deliveries." },
  { id: "cant-offline", q: "Why can I not go offline?", a: `You hold a delivery. Complete it or hand it back first. You can choose "Go offline after current deliveries": no new request comes and the app goes offline by itself after your last delivery.` },
  { id: "otp", q: "The customer did not get the OTP.", a: `Tap "Customer didn't get the code" to send it again. The customer can also open the order in ${site.name} (app or website) and tap "Show OTP here". You never see the OTP yourself: the customer reads it to you and you type it in.` },
  { id: "otp-locked", q: "It says too many wrong OTPs.", a: `After too many wrong codes the order is locked. Stay with the customer and call ${site.supportPhone}. Only ${site.name} staff can complete a locked delivery.` },
  { id: "cant-deliver", q: "I cannot deliver an order. What do I do?", a: `Open "Can't complete this delivery?" on the delivery screen and choose the reason. Before you collect the order it is handed back and offered to another rider. After you collect it, bring it back to the pickup point and do not collect any money for that attempt.` },
  { id: "cash", q: "What do I do with cash I collect?", a: `It belongs to ${site.name}. Hand it over as agreed with ${site.name}. Staff record each hand-over, and the home screen shows the cash still to hand over.` },
  { id: "payout", q: "Where do I see my earnings and payouts?", a: `In the Earnings tab. An earning is added after each delivery completed with the customer's OTP. "To be paid" is waiting for a payout, "Processing" is in a payout being sent, and "Paid" appears only after ${site.name} has marked the payout paid with its reference.` },
  { id: "payment-pending", q: "The app says the online payment is not confirmed.", a: `Do not collect cash and do not hand over the order. Tap Check again, and if it stays the same call ${site.supportPhone}.` },
  { id: "delete", q: "How do I delete my delivery partner account?", a: "Use the Delete account page. It works without the app and without signing in." },
];

/** FAQ structured data for a page that shows these questions (same shape the service pages use). */
export function faqNode(url: string, faqs: FaqItem[]) {
  return { "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) };
}
