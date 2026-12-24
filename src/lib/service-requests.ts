/** Shared by the public request form, its server action and the admin inbox. No server-only imports. */
export const REQUEST_KINDS = ["gift_order", "sweets_order", "food_order", "cake_order", "delivery_order", "bulk_quote", "pickup_drop"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_URGENCIES = ["asap", "today", "scheduled"] as const;
export type RequestUrgency = (typeof REQUEST_URGENCIES)[number];
export const REQUEST_STATUSES = ["new", "contacted", "confirmed", "completed", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const KIND_LABEL: Record<RequestKind, string> = { gift_order: "Gift order", sweets_order: "Sweets order", food_order: "Food order", cake_order: "Cake order", delivery_order: "Urgent delivery", bulk_quote: "Bulk quotation", pickup_drop: "Pickup and drop" };
export const URGENCY_LABEL: Record<RequestUrgency, string> = { asap: "As soon as possible", today: "Later today", scheduled: "On a date and time" };
export const STATUS_LABEL: Record<RequestStatus, string> = { new: "New", contacted: "Contacted", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled" };

/**
 * The same five statuses in the customer's words (Account → Service requests). A request is not a booking:
 * "Received" promises a call, never a delivery, and nothing here states a time.
 */
export const CUSTOMER_STATUS: Record<RequestStatus, { label: string; line: string }> = {
  new: { label: "Received", line: "We have your request. Our team will call you to confirm the details and the charge." },
  contacted: { label: "In discussion", line: "We have spoken to you about this. It is not confirmed yet." },
  confirmed: { label: "Confirmed", line: "Confirmed. We will deliver as agreed with you on the call." },
  completed: { label: "Completed", line: "This request has been completed." },
  cancelled: { label: "Cancelled", line: "This request was cancelled." },
};
/** The steps a request moves through, for the progress line; a cancelled one shows no steps. */
export const CUSTOMER_STEPS: { status: RequestStatus; label: string }[] = [{ status: "new", label: "Received" }, { status: "contacted", label: "Contacted" }, { status: "confirmed", label: "Confirmed" }, { status: "completed", label: "Completed" }];

/**
 * The kinds a customer can start from their account (the + on Account → Service requests), in the order shown,
 * with the heading and button the form carries there. The Hindi line is the one the kind's public page uses.
 */
export const NEW_REQUEST_OPTIONS: { kind: RequestKind; label: string; blurb: string; title: string; hindi: string; submit: string }[] = [
  { kind: "gift_order", label: "Gift", blurb: "Birthday, anniversary or any occasion", title: "Tell us about your gift", hindi: "गिफ्ट की जानकारी भरें, हम कॉल करके पक्का करेंगे।", submit: "Send gift request" },
  { kind: "cake_order", label: "Cake", blurb: "Made to order, with a name or message", title: "Tell us about your cake", hindi: "मौका, वज़न, फ्लेवर और तारीख बताइए।", submit: "Send cake request" },
  { kind: "sweets_order", label: "Sweets", blurb: "Mithai boxes for home or gifting", title: "Tell us what you'd like", hindi: "कौन सी मिठाई और कितनी चाहिए, यहाँ लिखें।", submit: "Send sweets request" },
  { kind: "food_order", label: "Food", blurb: "Meals and fast food, taken by request", title: "Tell us what you'd like to eat", hindi: "क्या खाना चाहिए, किस समय और कहाँ, यहाँ लिखें।", submit: "Send food request" },
  { kind: "bulk_quote", label: "Bulk order", blurb: "Many boxes or hampers: ask for a quotation", title: "Request a quotation", hindi: "संख्या, तारीख और जगह बताइए, हम कोटेशन भेजेंगे।", submit: "Request quotation" },
  { kind: "delivery_order", label: "Urgent delivery", blurb: "Something the shop doesn't list, brought to you", title: "Request fast delivery", hindi: "क्या और कहाँ चाहिए, यहाँ भरें। समय और शुल्क हम पहले बताएंगे।", submit: "Request fast delivery" },
  { kind: "pickup_drop", label: "Pickup and drop", blurb: "A rider to carry a parcel within the city", title: "Check availability and request a pickup", hindi: "पिकअप और ड्रॉप की जानकारी भरें। यह बुकिंग नहीं है, हम पहले पुष्टि करेंगे।", submit: "Check availability" },
];

/** One of the customer's own requests, as `my_service_requests()` (0081) returns it. No staff note, no handler. */
export type MyServiceRequest = {
  id: string; request_number: string; kind: RequestKind; status: RequestStatus; item_type: string; quantity: string | null; occasion: string | null;
  pickup_location: string | null; drop_location: string; destination: RequestDestination; place_name: string | null; place_detail: string | null; via_reception: boolean;
  recipient_name: string | null; gift_message: string | null; preferred_at: string | null; urgency: RequestUrgency; notes: string | null;
  quoted_charge: number | null; created_at: string; updated_at: string;
};

export const REQUEST_DESTINATIONS = ["home", "hotel", "office", "other"] as const;
export type RequestDestination = (typeof REQUEST_DESTINATIONS)[number];
export const REQUEST_DESTINATION_LABEL: Record<RequestDestination, string> = { home: "Home", hotel: "Hotel", office: "Office", other: "Other" };

export type ServiceRequestInput = {
  kind: RequestKind; name: string; phone: string; item: string; drop: string; pickup?: string; quantity?: string; occasion?: string;
  /** ISO timestamp, converted from the visitor's local time in the browser. */
  preferredAt?: string | null; urgency: RequestUrgency; notes?: string;
  destination?: RequestDestination; placeName?: string; placeDetail?: string; viaReception?: boolean;
  recipientName?: string; recipientPhone?: string; giftMessage?: string;
  /** Where the request came from, such as the business profile it was sent from. */
  context?: string;
};

/** Digits for a wa.me link, or null when no WhatsApp number is set. */
export function waDigits(whatsapp: unknown) {
  const d = typeof whatsapp === "string" ? whatsapp.replace(/\D/g, "") : "";
  return d.length >= 10 ? (d.length === 10 ? `91${d}` : d) : null;
}
export const waHref = (digits: string, text: string) => `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;

/** The request as a readable WhatsApp message, written from the customer's side. */
export function requestMessage(r: ServiceRequestInput, whenText: string | null, reference?: string | null) {
  const lines = [
    `MertaDeal ${KIND_LABEL[r.kind]} request${reference ? ` ${reference}` : ""}`,
    `Name: ${r.name}`, `Phone: ${r.phone}`,
    r.kind === "pickup_drop" ? `Item: ${r.item}` : `Need: ${r.item}`,
    r.quantity ? `Quantity: ${r.quantity}` : null,
    r.occasion ? `Occasion: ${r.occasion}` : null,
    r.context ? `From: ${r.context}` : null,
    r.pickup ? `Pickup: ${r.pickup}` : null,
    `${r.kind === "pickup_drop" ? "Drop" : "Deliver to"}: ${r.destination && r.destination !== "home" ? `${REQUEST_DESTINATION_LABEL[r.destination]}, ` : ""}${[r.placeName, r.placeDetail, r.drop].filter(Boolean).join(", ")}`,
    r.viaReception ? "Hand over at reception" : null,
    r.recipientName ? `Receiver: ${r.recipientName}${r.recipientPhone ? `, ${r.recipientPhone}` : ""}` : null,
    r.giftMessage ? `Gift message: ${r.giftMessage}` : null,
    `When: ${whenText ?? URGENCY_LABEL[r.urgency]}`,
    r.notes ? `Notes: ${r.notes}` : null,
  ];
  return lines.filter(Boolean).join("\n");
}
