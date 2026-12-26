import type { Enums, Tables, Database } from "./database";
/** Row type of a view (the generated file only exports table helpers). */
export type Views<T extends keyof Database["public"]["Views"]> = Database["public"]["Views"][T]["Row"];

/** Row of v_product_cards with real nullability (information_schema reports every view column as nullable). */
export type ProductCard = {
  id: string; name: string; slug: string; pack_label: string | null; weight_value: number; weight_unit: string; image_url: string | null; images: string[]; base_mrp: number;
  category_id: string; category_name: string; category_slug: string; brand_id: string | null; brand_name: string | null; brand_slug: string | null;
  is_local: boolean; is_veg: boolean; popularity_score: number; rating_avg: number; rating_count: number;
  /** Not sent by search_products (listing payloads carry only what a card renders); present on full view rows. */
  tags?: string[]; created_at?: string;
  inventory_id: string | null; selling_price: number | null; mrp: number | null;
  stock_qty: number | null; stock_status: Enums<"inventory_status"> | null; max_order_qty: number | null; discount_pct: number | null;
  /** Every listed size of this product (same name + brand), smallest first; empty or absent when it is the only size. */
  variants?: ProductVariant[];
};
/** One size of a product family, as product_pack_options returns it. */
export type ProductVariant = Pick<ProductCard, "id" | "name" | "slug" | "pack_label" | "weight_value" | "weight_unit" | "image_url" | "inventory_id" | "selling_price" | "mrp" | "stock_qty" | "stock_status" | "max_order_qty" | "discount_pct">;
export type ProductCardRow = Views<"v_product_cards">;
export type Category = Tables<"categories">;
export type Address = Tables<"addresses">;
export type Order = Tables<"orders">;
export type OrderItem = Tables<"order_items">;
export type Notification = Tables<"notifications">;
export type Coupon = Tables<"coupons">;
export type Banner = Tables<"banners">;
export type Profile = Tables<"profiles">;
export type Inventory = Tables<"inventory">;
export type Product = Tables<"products">;
export type DeliveryPartner = Tables<"delivery_partners">;
export type DeliveryZone = Tables<"delivery_zones">;
export type Setting = Tables<"settings">;
export type Review = Tables<"reviews">;
export type OrderStatus = Enums<"order_status">;
export type PaymentMethod = Enums<"payment_method">;
export type DeliveryType = Enums<"delivery_type">;
export type UserRole = Enums<"user_role">;

export type HomeFeed = {
  banners: Banner[];
  categories: Pick<Category, "id" | "name" | "slug" | "icon" | "color" | "image_url">[];
  best_sellers: ProductCard[];
  deals: ProductCard[];
  new_arrivals: ProductCard[];
  local_products: ProductCard[];
  popular: ProductCard[];
  buy_again: ProductCard[];
  recommended: ProductCard[];
};

export type SearchResult = { items: ProductCard[]; total: number; page: number; page_size: number; has_more: boolean; /** The query itself failed (shown as an error with Retry, never as "no products"). */ error?: boolean };
export type SearchSuggest = {
  products: { id: string; name: string; slug: string; image_url: string | null; pack_label: string | null; selling_price: number | null; brand_name: string | null }[];
  brands: { id: string; name: string; slug: string }[];
  categories: { id: string; name: string; slug: string; icon: string | null }[];
};

/** The product's single listing: price, stock and per-order limit. */
export type ProductOffer = { inventory_id: string; selling_price: number; mrp: number; stock_qty: number; status: Enums<"inventory_status">; max_order_qty: number; discount_pct: number };
export type ProductReview = { id: string; rating: number; title: string | null; comment: string | null; created_at: string; user_name: string };
export type ProductDetail = ProductCard & {
  tags: string[]; created_at: string;
  description: string | null; ingredients: string | null; nutrition: Record<string, number | string> | null; manufacturer: string | null; country_of_origin: string | null;
  shelf_life: string | null; seller_name: string | null; seller_address: string | null; seller_license: string | null;
  /** Made-to-order cake options (0049): what this product offers. */
  eggless_option: boolean; eggless_extra: number; cake_message: boolean;
  offers: ProductOffer[]; related: ProductCard[]; frequently_bought: ProductCard[]; more_from_brand: ProductCard[]; reviews: ProductReview[];
};

export type CartLine = { id: string; inventory_id: string; product_id: string; name: string; slug: string; image_url: string | null; pack_label: string | null; brand_name: string | null; quantity: number; unit_price: number; unit_mrp: number; line_total: number; stock_qty: number; max_order_qty: number; available: boolean;
  /** Quantity is above the product's per-order limit (limit lowered after adding). */ over_limit?: boolean;
  /** Price when the quantity was last set; `price_changed` once the current price differs. */ price_at_add?: number | null; price_changed?: boolean;
  /** Cake options chosen on this line (0049); `unit_price` already includes `eggless_extra`. */ eggless?: boolean; eggless_extra?: number; cake_message?: string | null };
export type CartIssue = { product_id: string; inventory_id?: string; name: string; quantity?: number; available_qty: number; max_order_qty?: number; reason?: "unavailable" | "stock" | "limit" };
/** reorder RPC: lines left out, and lines added with fewer packs than ordered last time. */
export type ReorderResult = { added: number; skipped: { name: string; reason?: string }[]; adjusted?: { name: string; requested: number; added: number; reason: "limit" | "stock" }[] };
export type CartSummary = {
  cart_id?: string; empty: boolean;
  /** False outside business hours or when ordering is switched off (settings). */ business_open?: boolean;
  items: CartLine[]; item_count: number; issues: CartIssue[];
  subtotal: number; mrp_total: number; item_savings: number;
  coupon: { valid: boolean; coupon_id?: string; code?: string; title?: string; discount?: number; reason?: string } | null; coupon_discount: number;
  delivery_fee: number; /** Fee waived because a threshold or referral reward applies (shown struck through). */ delivery_fee_waived?: number; referral_delivery_credit?: boolean; express_fee: number; platform_fee: number; tax: number; tax_rate: number; total: number;
  free_delivery_threshold: number; free_delivery_gap: number; min_order_amount: number; meets_min_order: boolean;
  address: Address | null; zone: { id: string; name: string; express_supported: boolean } | null;
  serviceable: boolean; service_message: string | null; eta_min_minutes: number; eta_max_minutes: number; distance_km: number; delivery_type: DeliveryType;
};

export type Serviceability = { serviceable: boolean; message?: string; zone_id?: string; zone_name?: string; area?: string; pincode?: string; city?: string; city_slug?: string; delivery_fee?: number; min_order_amount?: number; free_delivery_threshold?: number; eta_min_minutes?: number; eta_max_minutes?: number; express_supported?: boolean };

export type PickupPoint = { name: string; phone: string | null; address_line1: string | null; area: string | null; lat: number | null; lng: number | null };
export type OrderHistoryEntry = { status: OrderStatus; note: string | null; created_at: string; actor_role: UserRole | null };
export type TrackingRider = { name: string | null; phone: string | null; avatar_url: string | null; vehicle_type: string; vehicle_number: string | null; rating_avg: number };
export type TrackingLocation = { lat: number; lng: number; heading: number | null; speed_mps: number | null; accuracy_m: number | null; recorded_at: string };
export type OrderTracking = {
  order: Order;
  items: OrderItem[];
  history: OrderHistoryEntry[];
  /** Where the order is packed and collected from (settings.pickup_point). */ pickup: PickupPoint;
  payment: { provider: string; method: PaymentMethod; status: Enums<"payment_status">; amount: number; provider_order_id: string | null; refund_required: boolean } | null;
  /** Direct UPI payment (0042): what the customer told us, and whether the admin looked and found nothing. */
  upi_claim?: { reference: string | null; claimed_at: string | null; checked_at: string | null } | null;
  assignment: { id: string; status: Enums<"assignment_status">; accepted_at: string | null; picked_up_at: string | null; delivered_at: string | null; distance_km: number | null; earning: number | null; cod_amount: number; expires_at: string; rider: TrackingRider; last_location: TrackingLocation | null } | null;
  customer: { name: string; phone: string } | null;
  /** Always null once migration 0059 is applied (no plain code is stored); before it, the customer's code while out for delivery. The customer's screen reads `customer_delivery_code` instead. */ delivery_otp: string | null;
  /** Too many wrong OTP attempts: the handover must go through support. */ otp_locked?: boolean | null;
  can_review: boolean;
  reviews: { target: Enums<"review_target">; product_id: string | null; rating: number; status: Enums<"review_status"> }[];
  viewer: "admin" | "customer" | "rider";
};

/** How the delivery code SMS for one request went (0059). `pending` / `queued`: asked for, the SMS panel has not answered yet. */
export type DeliveryCodeSmsStatus = "pending" | "queued" | "sent" | "failed" | "unavailable" | "no_recipient";

/** `rider_delivery_otp_state`: what the rider app may know about the code for its own assignment. Never the code. */
export type RiderDeliveryCodeState = {
  applies: boolean; arrived: boolean; locked: boolean; attempts_left: number; max_attempts: number; expiry_minutes: number;
  sms: { status: DeliveryCodeSmsStatus | null; at: string | null; /** Last two digits of the number it went to. */ phone_tail: string | null; live: boolean; expires_at: string | null };
  /** The customer has a code open on their own order screen right now. */
  customer_has_code: boolean;
  resend: { left: number; max: number; cooldown_seconds: number; retry_in_seconds: number };
  /** 0063: digits in the current code (6; codes made before 0063 have 4). Absent before 0063 = 4. */
  code_length?: number;
  /** 0063: the current code used up its tries; a new one has to be sent. */
  new_code_needed?: boolean;
  /** 0063: tries left on the order as a whole (`attempts_left` is already capped by it). */
  total_attempts_left?: number;
  /** 0063: >0 = this rider typed too many wrong codes recently and must wait this many seconds. */
  wrong_limit_seconds?: number;
};

/** `customer_delivery_code`: the customer's own view. `code` is present only in the answer to a reveal. */
export type CustomerDeliveryCode = {
  available: boolean; arrived?: boolean; locked?: boolean; expiry_minutes?: number;
  /** 0063: the OTP's length (6) and the order number. Absent before it, when codes were 4 digits. */ code_length?: number; order_number?: string;
  sms?: { status: DeliveryCodeSmsStatus | null; at: string | null; phone_tail: string | null; live: boolean };
  app?: { live: boolean; issued_at: string | null; expires_at: string | null };
  code?: string | null;
};

export type RiderAssignment = {
  id: string; status: Enums<"assignment_status">; offered_at: string; expires_at: string; responded_at: string | null; picked_up_at: string | null; delivered_at: string | null;
  distance_km: number | null; earning: number; cod_amount: number; pickup_lat: number; pickup_lng: number; drop_lat: number | null; drop_lng: number | null;
  /** 0051: set by rider_mark_arrived; absent until that migration is applied. */
  arrived_pickup_at?: string | null; arrived_customer_at?: string | null; handover_method?: string | null;
  order: { id: string; order_number: string; status: OrderStatus; total: number; item_count: number; payment_method: PaymentMethod;
    /** 0075: the order's payment as the database holds it; absent until that migration is applied. `payment_confirmed` is true only for an online order held as paid or authorised (the test `verify_delivery_otp` makes). */
    payment_status?: Enums<"payment_status">; payment_confirmed?: boolean;
    delivery_instructions: string | null; address: Address; promised_at: string | null; created_at: string };
  pickup: PickupPoint & { lat: number; lng: number };
  items: { name: string; quantity: number; pack_label: string | null; eggless?: boolean; cake_message?: string | null }[];
};

export type RiderStats = { rider: DeliveryPartner; today_deliveries: number; today_earnings: number; week_earnings: number; cod_in_hand: number; cash_due?: number; new_requests: number; active: number };
export type AdminStats = { total_orders: number; today_orders: number; gmv: number; today_gmv: number; revenue: number; customers: number; riders: number; online_riders: number; to_pack: number; pending_orders: number; cancelled_orders: number; avg_delivery_minutes: number | null; on_time_pct: number | null; pending_reviews: number; open_tickets: number; refunds_pending: number; low_stock: number; daily: { day: string; orders: number; gmv: number }[]; status_breakdown: Record<string, number> };

export type PublicSettings = Record<string, unknown>;

/* ---------- Rider account deletion (0084) ---------- */
export type RiderDeletionStatus = "pending" | "verified" | "processing" | "completed" | "rejected" | "cancelled";
export type RiderDeletionVerifyMethod = "call_registered_number" | "in_person" | "app_session";
export type RiderDeletionBlocker = { code: "active_delivery" | "cash_due" | "upi_unconfirmed" | "unpaid_earnings" | "payout_processing"; message: string; count?: number; amount?: number };
/** `_rider_deletion_plan`: what blocks a deletion, and counts of what it would keep and remove. */
export type RiderDeletionPlan = {
  blockers: RiderDeletionBlocker[];
  keep: { assignments?: number; earnings?: number; payouts?: number; cash_handovers?: number; cash_collections?: number; delivery_photos?: number; ratings?: number };
  remove: { gps_points?: number; notifications?: number; push_subscriptions?: number; addresses?: number; applications?: number };
};
export type RiderDeletionFile = { bucket: string; path: string };
/** Written on the request by `admin_execute_rider_deletion`; `files.left` are the ones nobody has removed yet. */
export type RiderDeletionSummary = {
  mode?: "erased"; label?: string; partner_id?: string;
  deleted?: Record<string, number | boolean | null>; kept?: RiderDeletionPlan["keep"]; kept_why?: Record<string, string>;
  files?: { to_remove?: RiderDeletionFile[]; removed?: RiderDeletionFile[]; left?: RiderDeletionFile[] };
};
/** One row of `admin_rider_deletion_requests`. The contact is always masked; `partner.phone` is the number on the rider record. */
export type RiderDeletionRequest = {
  id: string; source: "web" | "app"; status: RiderDeletionStatus; name: string | null; contact_masked: string | null; contact_kind: "mobile" | "email" | null; reason: string | null;
  matched_by: "auto" | "staff" | "session" | null; created_at: string;
  partner: { id: string; name: string | null; phone: string | null; status: string; deleted: boolean } | null;
  /** Web requests only: whether the typed contact is the one on the matched rider's record. Null when there is nothing to compare. */
  typed_matches_registered: boolean | null;
  verified_at: string | null; verified_via: RiderDeletionVerifyMethod | null; verification_note: string | null; verified_by_name: string | null;
  started_at: string | null; processed_at: string | null; processed_by_name: string | null;
  rejected_at: string | null; reject_reason: string | null; cancelled_at: string | null;
  plan: RiderDeletionPlan | null; summary: RiderDeletionSummary | null;
};
export type RiderDeletionOverview = {
  /** Setting `rider_account_deletion_days`; 0 = no time is stated anywhere. */ days: number;
  requests: RiderDeletionRequest[]; counts: Partial<Record<RiderDeletionStatus, number>>;
  riders: { id: string; name: string | null; phone: string | null; status: string }[];
};
/** `rider_my_account_deletion`: the signed-in rider's own request, if any. */
export type RiderDeletionMine = {
  /** False on a database without 0084: the app then says deletion requests are not switched on yet. */ supported: boolean;
  /** Deliveries in hand (accepted or collected): a request is refused while this is above 0. */ active: number; days: number;
  request: { id: string; status: RiderDeletionStatus; source: "web" | "app"; created_at: string; open: boolean; reject_reason: string | null } | null;
};
