import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/* ---- Select options. A list may be flat, or carry labelled groups that render as <optgroup>. ---- */
export type Option = { value: string; label: string };
export type OptionGroup = { label: string; options: Option[] };
export type GroupedOptions = (Option | OptionGroup)[];
export const isOptionGroup = (o: Option | OptionGroup): o is OptionGroup => "options" in o;
/** Flattens groups back to plain options, for code that looks a value up by its label. */
export const flattenOptions = (options: GroupedOptions): Option[] => options.flatMap((o) => (isOptionGroup(o) ? o.options : [o]));

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inrPrecise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹1,234 (whole rupees) or ₹1,234.50 when paise matter */
export function formatINR(value: number | string | null | undefined, opts: { precise?: boolean } = {}) {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return "₹0";
  if (opts.precise || Math.round(n) !== n) return inrPrecise.format(n);
  return inr.format(n);
}

export function formatNumber(value: number | string | null | undefined) {
  return new Intl.NumberFormat("en-IN").format(Number(value ?? 0));
}

export function formatDate(value: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...opts }).format(new Date(value));
}

export function formatDateTime(value: string | Date | null | undefined) {
  return formatDate(value, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

export function formatTime(value: string | Date | null | undefined) {
  return formatDate(value, { hour: "numeric", minute: "2-digit", hour12: true });
}

export function timeAgo(value: string | Date | null | undefined) {
  if (!value) return "";
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} hr ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} d ago`;
  return formatDate(value);
}

export function minutesUntil(value: string | Date | null | undefined) {
  if (!value) return null;
  return Math.round((new Date(value).getTime() - Date.now()) / 60000);
}

export function discountPct(mrp: number, price: number) {
  if (!mrp || mrp <= 0 || price >= mrp) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}

export function slugify(text: string) {
  return text.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}

export function initials(name: string | null | undefined) {
  if (!name) return "MD";
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}

export function maskPhone(phone: string | null | undefined) {
  if (!phone) return "";
  const d = phone.replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `${d.slice(0, 2)}XXXXX${d.slice(7)}` : phone;
}

export function isValidIndianMobile(phone: string) {
  return /^[6-9]\d{9}$/.test(phone.replace(/\D/g, "").slice(-10));
}

export function isValidPincode(p: string) {
  return /^[1-9][0-9]{5}$/.test(p);
}

/** Straight-line distance in km (haversine) — labelled as an estimate in the UI. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

/** Parses Postgres error text like `MIN_ORDER: Minimum order amount is ₹99` into a friendly message. */
/** Cart limit messages, shared by the server error mapping and the quantity controls. */
export const maxPerOrderMessage = (n: number) => `Maximum ${n} ${n === 1 ? "pack" : "packs"} per order`;
export const onlyAvailableMessage = (n: number) => (n <= 0 ? "Out of stock" : `Only ${n} available`);

export function friendlyError(err: unknown): string {
  const raw = typeof err === "string" ? err : err instanceof Error ? err.message : (err as { message?: string })?.message ?? "Something went wrong";
  // Cart limits (add_to_cart): "MAX_PER_ORDER: 5" / "ONLY_AVAILABLE: 3".
  const limit = raw.match(/^MAX_PER_ORDER:\s*(\d+)/);
  if (limit) return maxPerOrderMessage(Number(limit[1]));
  const avail = raw.match(/^ONLY_AVAILABLE:\s*(\d+)/);
  if (avail) return onlyAvailableMessage(Number(avail[1]));
  const due = raw.match(/^AMOUNT_ABOVE_DUE:\s*([\d.]+)/);
  if (due) return `That's more than the rider holds — at most ₹${Number(due[1]).toFixed(2)} is due.`;
  const notPackable = raw.match(/^NOT_PACKABLE:\s*(\w+)/);
  if (notPackable) return notPackable[1] === "confirmed" ? "Tap Start packing first." : `This order is ${notPackable[1].replace(/_/g, " ")}, so it can't be packed.`;
  if (raw.startsWith("UNIT_NOT_ALLOWED:")) return raw.slice("UNIT_NOT_ALLOWED:".length).trim();
  if (raw.startsWith("BARCODE_IN_USE:")) return `That barcode is already on ${raw.slice("BARCODE_IN_USE:".length).trim()}.`;
  for (const code of ["CAPACITY_FULL", "HANDOVER_SCAN_REQUIRED", "EXCEPTION_PENDING", "INVALID_QUANTITY", "GRN_POSTED", "NO_LINES", "CARTON_SIZE_REQUIRED", "NOT_LISTED", "INVALID_PRICE", "NOTHING_TO_PAY", "REFERENCE_REQUIRED", "INVALID_RULES", "SERVICE_REQUEST", "LISTING", "BUSINESS_INCOMPLETE", "UPI", "BOUNDARY_INVALID", "NAME_INVALID", "INVALID_MINUTES", "PINCODE_MISSING", "CITY_NOT_FOUND", "RIDER_DELETE", "RIDER_DELETE_BLOCKED", "RIDER_DELETE_NO_MATCH", "RIDER_DELETED"]) if (raw.startsWith(`${code}:`)) return raw.slice(code.length + 1).trim();
  if (/^ZONE_NOT_FOUND/.test(raw)) return "That delivery area no longer exists. Refresh the page.";
  if (/MOBILE_NOT_VERIFIED/.test(raw)) return "Please confirm your mobile number with the OTP to place this order.";
  if (/RIDER_ACCOUNT_EXISTS/.test(raw)) return "This mobile number already has a delivery partner account. Sign in with your delivery partner email and password instead of applying again.";
  if (/RIDER_APPLICATION_PENDING/.test(raw)) return "We already have your application and it is waiting for review. There is nothing more to fill in.";
  const below = raw.match(/^BELOW_COST:\s*([\d.]+)/);
  if (below) return `This price is below cost (₹${Number(below[1]).toFixed(2)}).`;
  if (/^BELOW_COST/.test(raw)) return raw.replace(/^BELOW_COST:?\s*/, "Below cost: ");
  if (/^OFFSET_ABOVE_EARNINGS/.test(raw)) return raw.replace(/^OFFSET_ABOVE_EARNINGS:\s*/, "Cash set-off too large: ");
  if (/^GRN_CANCELLED/.test(raw)) return "This receipt was cancelled.";
  if (/^SUPER_ADMIN_REQUIRED/.test(raw)) return "Only a super admin can do that.";
  if (/^INVALID_MODE/.test(raw)) return "Choose how the price should change.";
  if (/^ORDER_CLOSED/.test(raw)) return "This order is already closed.";
  if (/^ORDER_NOT_READY/.test(raw)) return "This order is not packed yet.";
  if (/^CANNOT_CANCEL/.test(raw)) return raw.includes("contact support") ? "This order is already being packed. Please contact support." : "This order can no longer be cancelled.";
  if (/^INVALID_STATE/.test(raw)) return "This delivery has already moved on (refresh to see its current state).";
  // SMS OTP could not be sent (Supabase sms_send_failed). The customer gets a plain line; the provider's text goes to the console for the admin.
  if (/Error sending confirmation OTP|sms_send_failed|verified tester|predefined SMS templates/i.test(raw)) {
    console.warn("sms otp:", raw);
    return /verified tester/i.test(raw) ? "OTP can't be sent to this number yet. Please try another number." : "We couldn't send the OTP right now. Please try again in a minute.";
  }
  if (raw.startsWith("ITEMS_UNAVAILABLE")) return "Some items in your cart changed (stock or per-order limit). Review your cart and try again.";
  if (/inventory_stock_qty_check|violates check constraint "inventory_stock/i.test(raw)) return "Some items just sold out. Review your cart and try again.";
  const map: Record<string, string> = {
    AUTH_REQUIRED: "Please sign in to continue.",
    CART_EMPTY: "Your cart is empty.",
    ITEM_UNAVAILABLE: "This item is no longer available.",
    OUT_OF_STOCK: "This item is out of stock.",
    CLOSED: "We're closed right now. You can schedule the delivery for later.",
    ADDRESS_NOT_FOUND: "Please select a delivery address.",
    INSUFFICIENT_WALLET: "Your wallet balance is not enough for this order.",
    EXPRESS_UNAVAILABLE: "Express delivery is not available in your area yet.",
    INVALID_SLOT: "Please choose a valid delivery slot.",
    COD_DISABLED: "Cash on Delivery is currently disabled.",
    FORBIDDEN: "You are not allowed to do that.",
    SESSION_EXPIRED: "Your session has expired. Sign in again to continue.",
    INVALID_REASON: "Pick what went wrong.",
    REASON_REQUIRED: "Describe what happened (at least 5 characters).",
    INVALID_AMOUNT: "Enter an amount above zero.",
    ACCOUNT_REQUIRED: "Apply from the Deliver with Merta Deal page; we create your delivery partner sign-in after a call.",
    OFFER_EXPIRED: "This delivery request has expired.",
    OFFER_TAKEN: "Another rider accepted this delivery first.",
    ALREADY_ON_DELIVERY: "You already carry the most orders allowed at once. Deliver one before accepting another.",
    RIDER_NOT_ACTIVE: "Your delivery partner account is not active yet: it is waiting for approval or has been paused. Contact Merta Deal.",
    NOT_A_RIDER: "This account is not registered as a delivery partner.",
    ACTIVE_DELIVERIES: "You have active deliveries. Complete all deliveries before going offline.",
    RIDER_OFFLINE: "This rider is offline. A rider must be online to take an order.",
    RIDER_FINISHING: "This rider is finishing their deliveries and going offline, so takes no new orders.",
    RIDER_FULL: "This rider already holds the most orders a rider may carry at once.",
    DELIVERED_REASON_REQUIRED: "Write how the order reached the customer (at least 10 characters).",
    RIDER_HAS_ORDER: "A rider has collected this order. Complete it with the customer's OTP, or use Complete without OTP.",
    RIDER_ON_ORDER: "A rider has accepted this order. Unassign the rider first, then mark it delivered.",
    NOT_PACKED_YET: "Only a packed order can be marked delivered. Pack it first.",
    INVALID_PAYMENT_MODE: "Choose whether the money came as cash or by UPI.",
    PRICE_ABOVE_MRP: "Selling price cannot be higher than MRP.",
    NEGATIVE_STOCK: "Stock cannot go below zero.",
    RESERVATION_MISMATCH: "Reserved stock does not match this order. Check the inventory passbook before retrying.",
    PASSBOOK_IMMUTABLE: "Passbook entries cannot be changed. Record a correction instead.",
    PRODUCT_HAS_HISTORY: "This product has records that must be kept (orders, stock, purchases, reviews or price changes). Use Delete product on its page: it is removed from the shop and every list, and those records stay.",
    PRODUCT_DELETED: "This product was deleted and can't be brought back. Add it again as a new product.",
    ORDER_NOT_DELIVERED: "You can review an order after it is delivered.",
    INSUFFICIENT_STOCK: "Some items just sold out. Review your cart and try again.",
    CONFIRMATION_REQUIRED: "Confirm before saving this change.",
    QUANTITY_REQUIRED: "Enter a quantity above zero.",
    QUANTITY_OUT_OF_RANGE: "That quantity is too large. Check the unit and try again.",
    WHOLE_GRAMS_REQUIRED: "Enter a whole number of grams.",
    WHOLE_PACKS_REQUIRED: "Enter a whole number of packs.",
    DIRECTION_REQUIRED: "Choose add or remove.",
    NOT_LISTED: "This product is not listed for sale yet, so it has no stock record. Add it to the store first.",
    NOT_SOLD_BY_WEIGHT: "Only products sold in g or kg can share stock by weight.",
    INVALID_BARCODE: "A barcode is 8 to 14 digits.",
    NOT_ASSIGNED: "This order is not assigned to you.",
    ORDER_NOT_FOUND: "Order not found.",
    ORDER_NOT_PACKED: "This order has not been packed yet.",
    NO_RIDER_ACCEPTED: "No delivery partner has accepted this order yet.",
    ALREADY_ASSIGNED: "A delivery partner is already on this order.",
    PACK_INCOMPLETE: "Scanning shows items still missing. Finish packing in the Scan section.",
    // Order flow (fulfil_order) and order timing (0062).
    PAYMENT_PENDING: "The online payment for this order has not been received yet.",
    CASH_NOT_CONFIRMED: "Confirm that the full cash amount was collected first.",
    INVALID_TRANSITION: "This order has already moved on (refresh to see its current state).",
    SLA_EVENT_IMMUTABLE: "Order timing records cannot be changed.",
    // Delivery code at the door (0059). None of these says how close a wrong code was.
    OTP_INCORRECT: "Incorrect OTP. Ask the customer to check the SMS and try again.",
    OTP_EXPIRED: "This OTP can't be used any more. Send a new one, or ask the customer to open their order in Merta Deal.",
    OTP_NOT_ISSUED: "No OTP has been sent yet. Send it, or ask the customer to open their order in Merta Deal.",
    OTP_LOCKED: "Too many wrong OTPs. Contact Merta Deal support to complete this delivery.",
    OTP_RATE_LIMITED: "Too many wrong OTPs in a short time. Wait a few minutes, then try again.",
    OTP_KEY_MISSING: "Delivery OTPs are not set up on the server yet. Contact Merta Deal support to complete this delivery.",
    OTP_EVENT_IMMUTABLE: "Delivery OTP records cannot be changed.",
    OTP_NOT_ARRIVED: "Mark that you have reached the customer first.",
    OTP_RESEND_WAIT: "Please wait a little before asking for another code.",
    OTP_RESEND_LIMIT: "No more codes can be sent by SMS for this delivery. Ask the customer to open their order screen for a code.",
    OTP_SEND_IN_PROGRESS: "A code is already being sent. Give it a few seconds.",
    OTP_SMS_UNAVAILABLE: "SMS is not set up for delivery codes. Ask the customer to open their order screen for the code.",
    // Preferred riders (0073) and photo proof of delivery (0074).
    RIDER_NOT_FOUND: "That rider no longer exists. Reload the page and try again.",
    INVALID_OFFER_SECONDS: "Use 0 for the normal time, or 15 to 900 seconds.",
    PROOF_REQUIRED: "Take a photo of the delivered order first.",
    PROOF_NOT_UPLOADED: "The photo did not reach the server. Take it again.",
    PROOF_PATH_INVALID: "This photo does not belong to this delivery. Take it again.",
    PROOF_TYPE: "The photo must be a JPG, PNG or WebP picture.",
    PROOF_TOO_LARGE: "The photo is larger than 5 MB. Take it again.",
    PROOF_LOCKED: "This delivery is complete. Its photo can no longer be changed.",
    NOTHING_TO_REFUND: "No money is held for this order, so there is nothing to refund.",
    REFUND_TOO_LARGE: "That is more than was paid for this order.",
    REFUND_REFERENCE_REQUIRED: "Enter the refund's reference number.",
    PROOF_STORAGE_UNAVAILABLE: "Photo storage is not set up yet. Contact Merta Deal support.",
    PROOF_IMMUTABLE: "Delivery proof cannot be changed.",
    NO_ACTIVE_DELIVERY: "The rider has not picked up this order, or it is already delivered.",
    OTP_RESEND_REFUSED: "A new code could not be requested. Ask the customer to open their order screen for a code.",
  };
  for (const [code, msg] of Object.entries(map)) {
    if (raw.startsWith(code)) return msg;
  }
  // Plain-language versions of common Supabase Auth / network messages.
  const patterns: [RegExp, string][] = [
    [/phone number has already been registered|phone.*already (been )?registered|phone_exists/i, "This mobile number already has a Merta Deal account. Sign in with it, or use a different number."],
    [/email address has already been registered|email.*already (been )?registered|email_exists|user already registered/i, "This email is already linked to another account. Use a different email."],
    [/invalid login credentials/i, "Wrong mobile number or PIN. Check them and try again."],
    [/token has expired or is invalid|otp.*expired|invalid otp/i, "That code is wrong or has expired. Request a new one."],
    [/for security purposes, you can only request this|rate limit|too many requests/i, "Too many attempts. Please wait a minute and try again."],
    [/failed to fetch|fetch failed|network ?error|load failed/i, "You seem to be offline. Check your internet connection and try again."],
    [/password should be at least/i, "Your PIN is too short."],
  ];
  for (const [re, msg] of patterns) if (re.test(raw)) return msg;
  const m = raw.match(/^[A-Z_]+:\s*(.+)$/);
  if (m) return m[1];
  return raw;
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function pluralize(n: number, one: string, many = one + "s") {
  return `${n} ${n === 1 ? one : many}`;
}
