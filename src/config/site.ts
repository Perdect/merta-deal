/** Brand + navigation configuration. Business rules (fees, thresholds) live in the `settings` table, not here. */
/** Marketing copy only — the live promise is `settings.delivery_eta_*` and each delivery zone. Keep in step with them. */
const DELIVERY_WINDOW = "30 minutes";
/**
 * The rider app's own address (26 Nov 2026). On mertadeal.com the customer app (scope "/") is installed for the
 * whole site, so Android opened /rider inside it and never offered the rider app. A separate host is a separate
 * app with its own install, storage and sign-in. `riderHostLive` turns on the move of mertadeal.com/rider to it:
 * keep it false until the DNS record exists and the host answers, or riders would be sent to nowhere.
 */
export const riderHost = { name: "rider.mertadeal.com", live: false } as const;

export const site = {
  name: "Merta Deal",
  /** Brand as written in the logo, titles and structured data (alternate: "Merta Deal"). */
  seoName: "MertaDeal",
  tagline: "Your Daily Kirana, At Better Prices!",
  /** The owner's one-line description (2026-11-09); the delivery target follows it where there is room. */
  description:
    `MertaDeal is an online grocery, sweets, cakes, bakery items, and dry fruits home delivery service operating in Merta City, Rajasthan. Local delivery with a ${DELIVERY_WINDOW} target on eligible orders.`,
  /** The same sentence on its own, for places that add their own promise. */
  descriptionShort: "MertaDeal is an online grocery, sweets, cakes, bakery items, and dry fruits home delivery service operating in Merta City, Rajasthan.",
  deliveryWindow: DELIVERY_WINDOW,
  deliveryWindowShort: "30 min",
  city: "Merta City",
  state: "Rajasthan",
  defaultPincode: "341510",
  center: { lat: 26.6486, lng: 74.0334 },
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  locale: "en-IN",
  currency: "INR",
  supportPhone: "+91 88750 20202",
  supportEmail: "support@mertadeal.com",
  /** The city as customers write it in Hindi (official spelling first; the common transliteration second). */
  cityHindi: "मेड़ता सिटी",
  cityHindiAlt: "मेरता सिटी",
  /** Pincodes with at least one active delivery zone (kept in step with `delivery_zones`). */
  servicePincodes: ["341510"],
  /**
   * Verified public profiles of the business (Instagram, Facebook, YouTube, WhatsApp channel, Google Business Profile
   * URL…). Listed in Organization `sameAs` and the footer only once they exist; never guessed.
   */
  socialProfiles: ["https://www.instagram.com/mertadeal/"] as readonly string[],
  /**
   * The MD Rider app's page on Google Play (https://play.google.com/store/apps/details?id=com.mertadeal.rider).
   * Empty until the app is really published: `/delivery-partner` shows a Google Play button only when this
   * holds an address, and nothing ("coming soon" included) while it is empty.
   */
  riderPlayStoreUrl: "" as string,
} as const;

/** Mobile bottom navigation. Cart lives in the header and the floating cart bar; orders inside Account. */
export const customerNav = [
  { href: "/", label: "Home", icon: "home", match: ["/"] },
  { href: "/categories", label: "Categories", icon: "grid", match: ["/categories", "/c/"] },
  { href: "/search", label: "Search", icon: "search", match: ["/search"] },
  { href: "/account", label: "Account", icon: "user", match: ["/account", "/orders", "/login", "/track"] },
] as const;

export const riderNav = [
  { href: "/rider", label: "Home", icon: "home" },
  { href: "/rider/deliveries", label: "Deliveries", icon: "bike" },
  { href: "/rider/earnings", label: "Earnings", icon: "wallet" },
  { href: "/rider/profile", label: "Profile", icon: "user" },
] as const;


