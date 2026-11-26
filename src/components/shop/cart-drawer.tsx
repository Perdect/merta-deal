"use client";
import { notifySessionChanged } from "@/stores/me-store";
import * as React from "react";
import Link from "next/link";
import Script from "next/script";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { hasCake, lineOptionsText } from "@/lib/cake";
import { ChevronLeft, X, Lock, Clock, TicketPercent, ReceiptText, Check, Home, Briefcase, MapPin, Zap, CalendarClock, CreditCard, Landmark, Banknote, ShoppingBag, BadgePercent, Truck, QrCode } from "lucide-react";
import type { Address, CartLine, PaymentMethod, ProductCard as ProductCardType } from "@/types/app";
import { haptic } from "@/lib/haptics";
import { applyCouponAction, getCartSummary, removeCouponAction } from "@/lib/actions/cart";
import { packLimit, setLineQuantity } from "@/lib/cart-sync";
import { placeOrderAction } from "@/lib/actions/checkout";
import { orderNote } from "@/lib/destinations";
import { useUpiDetails } from "@/hooks/use-upi-details";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useCartStore } from "@/stores/cart-store";
import { useCheckoutStore } from "@/stores/checkout-store";
import { useLocationStore, adoptAddress } from "@/stores/location-store";
import { useHydrated } from "@/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/states";
import { QuantityStepper } from "@/components/ui/misc";
import { toast } from "@/components/ui/toast";
import { AddressSheet, addressLine, addressTitle } from "./address-sheet";
import { PlaceOrderSheet } from "./place-order-flow";
import { DeliveryAddressRow, useCheckoutGate } from "./checkout-gate";
import { ProductImage } from "./product-image";
import { ProductCard } from "./product-card";
import { LoginModal } from "@/components/auth/login-modal";
import { ScheduleSheet } from "./schedule-sheet";
import { parseSlotKey, slotSummary, slotWindow } from "@/lib/slots";
import { cn, formatINR } from "@/lib/utils";
import { etaText } from "@/lib/eta";
import { site } from "@/config/site";

declare global { interface Window { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void } } }

/** `blocked`: why this customer cannot use it at all (first order only, already used, …); the minimum is checked against the cart. */
type Coupon = { code: string; title: string; min_order_amount: number; blocked?: string | null };
type Props = {
  signedIn: boolean; isGuest: boolean; addresses: Address[]; walletBalance: number; razorpayEnabled: boolean; codEnabled: boolean; /** Setting `order_mobile_otp_required`: guests confirm their number by OTP before the payment step. */ verifyMobile?: boolean; /** Setting `business_hours`, for the closed-shop message. */ hours?: { open: string; close: string } | null; slots: string[]; /** Slot rules from settings: lead time and days offered. */ slotRules: { leadMinutes: number; daysAhead: number };
  coupons: Coupon[]; user: { name: string | null; phone: string | null }; eta: { min: number; max: number };
};
const TYPE_ICON = { home: Home, work: Briefcase, other: MapPin };
const ONLINE: PaymentMethod[] = ["upi", "card", "netbanking"];

function Row({ label, sub, value, strike, strong }: { label: string; sub?: React.ReactNode; value: React.ReactNode; strike?: number; strong?: boolean }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 py-2", strong && "border-t border-line pt-3")}>
      <div className="min-w-0"><p className={cn("text-sm", strong ? "text-base font-bold text-ink" : "text-ink-2")}>{label}</p>{sub ? <p className="text-xs text-info">{sub}</p> : null}</div>
      <p className={cn("shrink-0 tabular text-sm", strong ? "text-base font-bold text-ink" : "text-ink")}>{strike && strike > 0 ? <span className="mr-1.5 text-xs text-ink-3 line-through">{formatINR(strike)}</span> : null}{value}</p>
    </div>
  );
}
function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn("rounded-2xl border border-line bg-card", className)}>{children}</section>;
}
function Radio({ on }: { on: boolean }) {
  return <span aria-hidden className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", on ? "border-brand-600 bg-brand-600" : "border-line-2 bg-card")}>{on ? <Check className="h-3 w-3 text-white" /> : null}</span>;
}
/** A payment choice as its own card: icon tile, name (+ optional badge), one line, and the radio. */
function PayOption({ id, current, onPick, icon, title, sub, badge }: { id: PaymentMethod; current: PaymentMethod; onPick: (m: PaymentMethod) => void; icon: React.ReactNode; title: string; sub?: string; badge?: string }) {
  const on = current === id;
  return (
    <button type="button" role="radio" aria-checked={on} onClick={() => { haptic("tick"); onPick(id); }}
      className={cn("flex w-full items-center gap-3 rounded-2xl border bg-card px-4 py-3.5 text-left shadow-card transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600", on ? "border-brand-600 bg-brand-50/60 ring-1 ring-brand-600" : "border-line hover:border-line-2")}>
      <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", on ? "bg-brand-600 text-white" : "bg-surface-2 text-ink-2")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold text-ink">{title}{badge ? <span className="rounded-md bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">{badge}</span> : null}</span>
        {sub ? <span className="mt-0.5 block text-xs leading-snug text-ink-3">{sub}</span> : null}
      </span>
      <Radio on={on} />
    </button>
  );
}

/**
 * The cart as a slide-in panel over whatever page the customer is on, with the payment step as a
 * second screen inside the same panel. The order of steps is shop → address → sign in → pay (see
 * useCheckoutGate): guests fill the cart and pick an address first and are only asked to sign in at
 * "Proceed to Pay". All totals come from cart_summary for the chosen address; placing the order goes
 * through place_order — this component only arranges them. The address and sign-in sheets live here
 * too and open from any page (cart store `sheet`), the panel itself need not be open.
 */
export function CartDrawer({ signedIn, isGuest, addresses: serverAddresses, walletBalance, razorpayEnabled, codEnabled, verifyMobile = false, hours = null, slots, slotRules, coupons, user, eta }: Props) {
  const router = useRouter();
  const hydrated = useHydrated();
  const step = useCartStore((s) => s.drawer);
  const openDrawer = useCartStore((s) => s.openDrawer);
  const closeDrawer = useCartStore((s) => s.closeDrawer);
  const sheet = useCartStore((s) => s.sheet);
  const openSheet = useCartStore((s) => s.openSheet);
  const closeSheet = useCartStore((s) => s.closeSheet);
  const leavingForOrder = useBackToClose(Boolean(step), closeDrawer);
  const summary = useCartStore((s) => s.summary);
  const setSummary = useCartStore((s) => s.setSummary);
  const location = useLocationStore((s) => s.location);

  const setAddressId = useCheckoutStore((s) => s.setAddressId);
  const addAddress = useCheckoutStore((s) => s.addAddress);
  const deliveryType = useCheckoutStore((s) => s.deliveryType);
  const setDeliveryType = useCheckoutStore((s) => s.setDeliveryType);
  const instructions = useCheckoutStore((s) => s.instructions);
  const setInstructions = useCheckoutStore((s) => s.setInstructions);
  const upi = useUpiDetails();
  const giftMessage = useCheckoutStore((s) => s.giftMessage);
  const setGiftMessage = useCheckoutStore((s) => s.setGiftMessage);
  const resume = useCheckoutStore((s) => s.resume);
  const setResume = useCheckoutStore((s) => s.setResume);
  const gate = useCheckoutGate({ summary, addresses: serverAddresses, signedIn, isGuest, verifyMobile });
  // The newest `proceed` for the resume-after-sign-in effect, which must not re-run every render.
  const proceedRef = React.useRef(gate.proceed);
  React.useEffect(() => { proceedRef.current = gate.proceed; });
  const { addresses, addressId, selectedAddress } = gate;

  const slotKey = useCheckoutStore((st) => st.slotKey);
  const setSlotKey = useCheckoutStore((st) => st.setSlotKey);
  const [payment, setPayment] = React.useState<PaymentMethod>(codEnabled ? "cod" : "upi");
  /** "Add exact location": the address list opens straight on the map for a new, pinned address. */
  const [pinFix, setPinFix] = React.useState(false);
  const pending = useCartStore((st) => st.pending);
  const notice = useCartStore((st) => st.notice);
  const setNotice = useCartStore((st) => st.setNotice);
  const placingRef = React.useRef(false);
  const [couponBusy, setCouponBusy] = React.useState(false);
  const [placing, setPlacing] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const [suggestions, setSuggestions] = React.useState<ProductCardType[]>([]);

  const s = summary;
  // Express can only stay selected while the delivery zone offers it.
  if (deliveryType === "express" && s && !s.zone?.express_supported) setDeliveryType("standard");
  // A persisted slot that has already started is no longer a choice; instant delivery is off outside business hours.
  // "Now" is read once per mount (a render must stay pure); the sheet itself recomputes slots when it opens.
  const [now] = React.useState(() => Date.now());
  const slotParsed = parseSlotKey(slotKey);
  const chosenSlot = deliveryType === "scheduled" && slotParsed && slotWindow(slotParsed.date, slotParsed.range).start.getTime() > now ? slotKey : null;
  const instantOk = s?.business_open !== false;
  const canSchedule = slots.length > 0;
  const items = s?.items ?? [];
  const open = Boolean(step);
  const account = signedIn && !isGuest;
  // The payment step needs a session: someone who lands here signed out (e.g. Back after signing out) goes to
  // the cart. A guest with a session stays: since the no-OTP checkout, the name and mobile given with the
  // address are enough to pay, and `proceed()` saves them before opening this step.
  React.useEffect(() => { if (step === "pay" && (!signedIn || (verifyMobile && isGuest))) openDrawer("cart"); }, [step, signedIn, verifyMobile, isGuest, openDrawer]);
  React.useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeDrawer(); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = ""; window.removeEventListener("keydown", onKey); };
  }, [open, closeDrawer]);

  // A guest sent to sign in from "Proceed to Pay" comes back signed in: continue to the payment step
  // with the cart and address they had (merge_guest_cart moved both to the account).
  React.useEffect(() => {
    if (resume !== "pay" || !account || !hydrated) return;
    setResume(null); closeSheet();
    // Signed in from "Login to Proceed": carry on where the gate left off: the address step if there is no
    // address yet, else the payment step. The gate's rules (minimum order, stock, served area) still apply.
    void proceedRef.current();
  }, [resume, account, hydrated, setResume, closeSheet]);

  // Fresh totals whenever the panel opens, the address changes or the delivery option changes: the
  // delivery fee, ETA and serviceability all depend on the address, on the cart step too.
  React.useEffect(() => {
    if (!open || !signedIn) return;
    getCartSummary(addressId, deliveryType).then((s) => { if (s) setSummary(s); });
  }, [open, step, addressId, deliveryType, signedIn, setSummary]);

  // "You might also like": popular in-stock items, loaded once per drawer session.
  const suggestedRef = React.useRef(false);
  const hasItems = items.length > 0;
  React.useEffect(() => {
    if (step !== "cart" || suggestedRef.current || !hasItems) return;
    suggestedRef.current = true;
    fetch(`/api/search?sort=popular&inStock=1`).then((r) => r.json()).then((d: { items?: ProductCardType[] }) => setSuggestions(d.items ?? [])).catch(() => {});
  }, [step, hasItems]);

  const refresh = async () => setSummary(await getCartSummary(addressId, deliveryType));
  // Quantity changes go through the shared queue (optimistic, merged taps, server-checked limits).
  const onQty = (line: CartLine, qty: number) => {
    const lim = packLimit(line.max_order_qty, line.stock_qty);
    if (qty === lim.max && qty > (pending[line.inventory_id] ?? line.quantity)) toast.info(lim.message, "That's the most you can add of this item.");
    void setLineQuantity(line.inventory_id, qty);
  };
  const applyCoupon = async (c: string) => { if (!c.trim()) return; setCouponBusy(true); const r = await applyCouponAction(c); if (r.ok) { haptic("success"); toast.success(`Coupon applied — you save ${formatINR(r.data.discount)}`); } else { haptic("warn"); toast.error(r.error); } await refresh(); setCouponBusy(false); };
  const removeCoupon = async () => { setCouponBusy(true); await removeCouponAction(); await refresh(); setCouponBusy(false); };

  const empty = !s || s.empty || !items.length;
  const deliveryWaived = Number(s?.delivery_fee_waived ?? 0);
  const savings = s ? s.item_savings + s.coupon_discount + deliveryWaived : 0;
  // A delivery time is only promised for a served address (cart_summary) or a served picked location.
  // With an address: that address's zone. Without one (a guest, or nobody signed in): the chosen location's
  // zone, else the shop's own delivery time from settings, so the cart never hides the promise behind a login.
  const etaLabel = selectedAddress && s?.serviceable ? etaText(s.eta_min_minutes, s.eta_max_minutes)
    : !selectedAddress && hydrated && location?.serviceable ? etaText(location.etaMin, location.etaMax)
    : !selectedAddress ? etaText(eta.min, eta.max) : null;
  const headerLine = selectedAddress ? `${addressTitle(selectedAddress)} · ${addressLine(selectedAddress)}` : hydrated && location ? location.label : `Delivering across ${site.city}`;
  const walletOk = walletBalance >= (s?.total ?? 0);
  // The wallet is offered only to someone who has money in it; nobody is shown a ₹0 option they cannot use.
  // A gift message is asked for only when the order has a cake in it.
  const cakeInCart = hasCake(items);

  const payBlocker = !s ? null : !addressId ? "Select or add a delivery address to continue."
    : !s.serviceable ? (s.service_message ?? "We don't deliver to this address yet.")
    : gate.cartBlocker ? gate.cartBlocker
    : deliveryType === "scheduled" && !chosenSlot ? "Pick a delivery slot to continue."
    : deliveryType !== "scheduled" && !instantOk ? (canSchedule ? "We're closed right now. Schedule your order for a slot instead." : "We're closed right now. Please place your order once we reopen.")
    : payment === "wallet" && !walletOk ? "Your wallet balance doesn't cover this order. Choose another payment method."
    : ONLINE.includes(payment) && !razorpayEnabled && !(payment === "upi" && upi?.payNow) ? "Online payment isn't available yet. Choose Cash on Delivery."
    : null;

  const scheduledRange = () => {
    const p = parseSlotKey(chosenSlot);
    if (deliveryType !== "scheduled" || !p) return {};
    const w = slotWindow(p.date, p.range);
    return { scheduledStart: w.start.toISOString(), scheduledEnd: w.end.toISOString() };
  };

  // One order per tap: `placingRef` blocks re-entry while the request is in flight (the button also
  // shows a spinner); place_order itself is transactional, so a retry after a failure is safe.
  const place = async () => {
    if (!addressId || !s || placingRef.current) return;
    placingRef.current = true; setConfirming(false); setPlacing(true);
    const res = await placeOrderAction({ addressId, paymentMethod: payment, deliveryType, instructions: orderNote(instructions, cakeInCart ? giftMessage : ""), ...scheduledRange(), expectedTotal: s ? Number(s.total) : undefined });
    if (!res.ok) {
      // Nothing was ordered and the cart is untouched; reload it so any change (stock, limit, price) shows.
      toast.error(res.error);
      const fresh = await getCartSummary(addressId, deliveryType);
      if (fresh) { setSummary(fresh); if (fresh.issues.length) openDrawer("cart"); }
      placingRef.current = false; setPlacing(false); return;
    }
    const order = res.data;
    const done = (q: string) => { leavingForOrder(); closeDrawer(); setSummary(null); setInstructions(""); setGiftMessage(""); router.replace(`/orders/${order.order_id}?${q}`); placingRef.current = false; setPlacing(false); };
    if (!order.payment_required) { done("placed=1"); return; }
    try {
      const r = await fetch("/api/payments/razorpay/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: order.order_id }) });
      const d = await r.json();
      if (!r.ok) { toast.error(d.error ?? "Could not start payment"); done("payment=setup"); return; }
      if (!window.Razorpay) { toast.error("Payment library failed to load. Check your connection."); done("payment=pending"); return; }
      const rzp = new window.Razorpay({
        key: d.keyId, amount: d.amount, currency: d.currency, name: "Merta Deal", description: `Order ${d.orderNumber}`, order_id: d.razorpayOrderId, prefill: d.prefill, theme: { color: "#329537" },
        handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          const v = await fetch("/api/payments/razorpay/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: order.order_id, ...resp }) });
          if (v.ok) done("placed=1"); else { const e = await v.json(); toast.error(e.error ?? "Payment verification failed"); done("payment=failed"); }
        },
        modal: { ondismiss: () => { toast.warning("Payment not completed", "Your order is saved; you can retry payment from the order page."); done("payment=pending"); } },
      });
      rzp.open();
    } catch { toast.error("Could not start payment"); done("payment=pending"); }
    setPlacing(false);
  };

  if (!hydrated) return null;

  const sheets = (
    <>
      <PlaceOrderSheet open={confirming} onClose={() => setConfirming(false)} onPlace={() => void place()} address={selectedAddress} total={s?.total ?? 0} payment={payment} upi={Boolean(upi)} upiNow={Boolean(upi?.payNow) && !razorpayEnabled} />
      {sheet === "schedule" && s ? (
        <ScheduleSheet onClose={closeSheet} ranges={slots} leadMinutes={slotRules.leadMinutes} daysAhead={slotRules.daysAhead} instantAvailable={instantOk} hours={hours} etaLabel={etaLabel} itemCount={s.item_count}
          current={chosenSlot ? { type: "scheduled", key: chosenSlot } : { type: "standard" }}
          onConfirm={(c) => { if (c.type === "scheduled") { setSlotKey(c.key); setDeliveryType("scheduled"); } else if (deliveryType === "scheduled") setDeliveryType("standard"); closeSheet(); }} />
      ) : null}
      <AddressSheet open={sheet === "address"} startAdding={pinFix} onClose={() => { setPinFix(false); closeSheet(); }} addresses={addresses} selectedId={addressId} defaultName={user.name} defaultPhone={user.phone}
        onPick={(a, isNew) => { if (isNew) { addAddress(a); notifySessionChanged(); router.refresh(); } setAddressId(a.id); void adoptAddress(a); setPinFix(false); closeSheet(); }} />
      <LoginModal key={selectedAddress?.phone ?? ""} defaultMobile={selectedAddress?.phone} open={sheet === "login" && !account} onClose={() => { closeSheet(); setResume(null); }} onVerified={closeSheet} eta={`${eta.min}–${eta.max} minutes`} title={resume === "pay" ? "Login to place your order" : undefined} />
    </>
  );

  if (!open) return createPortal(sheets, document.body);

  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={step === "pay" ? "Payment options" : "Cart"}>
      {razorpayEnabled ? <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" /> : null}
      <div className="absolute inset-0 bg-ink/50 animate-fade-in" onClick={closeDrawer} />
      <aside className="absolute inset-y-0 right-0 flex w-full flex-col bg-surface shadow-float animate-slide-in-right sm:w-[460px]">
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-line bg-card px-3 py-3" style={{ paddingTop: "calc(var(--safe-top) + 12px)" }}>
          <button type="button" onClick={step === "pay" ? () => openDrawer("cart") : closeDrawer} aria-label={step === "pay" ? "Back to cart" : "Close cart"} className="tap flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-card text-ink hover:bg-surface-2"><ChevronLeft className="h-5 w-5" /></button>
          <div className="min-w-0 flex-1">
            {step === "cart" && selectedAddress && !empty ? (
              <DeliveryAddressRow address={selectedAddress} unserved={gate.unserved} serviceMessage={gate.serviceMessage} onChange={() => openSheet("address")} compact />
            ) : (
              <>
                <p className="font-display text-lg font-bold leading-tight text-ink">{step === "pay" ? "Payment Options" : "Cart"}</p>
                <p className="truncate text-xs text-ink-3">{headerLine}</p>
              </>
            )}
          </div>
          <button type="button" onClick={closeDrawer} aria-label="Close" className="hidden h-10 w-10 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 sm:flex"><X className="h-5 w-5" /></button>
        </div>
        {step === "cart" && savings > 0 && !empty ? <div className="bg-success-50 px-4 py-2 text-center text-sm text-brand-800">Yay! You <span className="font-bold">saved {formatINR(savings)}</span> on this order</div> : null}
        {step === "pay" && s ? <div className="border-b border-line bg-card px-4 py-2.5 text-base font-bold text-ink">To Pay: <span className="text-brand-700">{formatINR(s.total, { precise: true })}</span></div> : null}

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          {empty ? (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-2 text-ink-3"><ShoppingBag className="h-7 w-7" /></span>
              <p className="mt-4 font-display text-lg font-bold text-ink">Your cart is empty</p>
              <p className="mt-1 text-sm text-ink-3">Add groceries, sweets and cakes — delivered in minutes.</p>
              <Button className="mt-5 rounded-xl" href="/categories" onClick={closeDrawer}>Start shopping</Button>
            </div>
          ) : step === "cart" && s ? (
            <>
              {notice ? (
                <div className="relative">
                  <Alert tone="info" title={notice.title} className="pr-10">
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">{notice.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                  </Alert>
                  <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="tap absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-[#1e3a8a] hover:bg-info/10"><X className="h-4 w-4" /></button>
                </div>
              ) : null}
              {gate.unserved ? <Alert tone="danger">{gate.serviceMessage ?? "We don't deliver to this address yet."} <button type="button" onClick={() => openSheet("address")} className="font-bold underline underline-offset-2">Change address</button></Alert> : null}
              {/* Offers listed for this customer only (no typed-code box, at the owner's request); no offers = no card. */}
              {gate.mustVerify || s.coupon || coupons.length > 0 ? (
              <Card className="p-4">
                <h3 className="font-display text-base font-bold text-ink">Coupons & offers</h3>
                {gate.mustVerify ? (
                  <button type="button" onClick={() => void gate.proceed()} className="tap relative mt-3 block w-full overflow-hidden rounded-xl py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                    {/* Blurred bars only: no offer is shown or implied until the customer has signed in. */}
                    <span aria-hidden className="block space-y-4 opacity-70 blur-[5px]">
                      {[0, 1].map((i) => <span key={i} className="flex items-center gap-3"><span className="h-10 w-10 shrink-0 rounded-md bg-brand-200" /><span className="flex-1 space-y-2"><span className="block h-3 w-2/3 rounded bg-line-2" /><span className="block h-3 w-1/2 rounded bg-saffron-200" /></span><span className="h-8 w-16 rounded-lg bg-surface-2" /></span>)}
                    </span>
                    <span className="absolute inset-0 flex items-center justify-center gap-2 font-display text-base font-bold text-ink"><Lock className="h-5 w-5" aria-hidden /> Login to view coupons</span>
                  </button>
                ) : s.coupon?.valid && s.coupon_discount > 0 ? (
                  <div className="mt-3 flex items-center gap-3 rounded-xl bg-success-50 px-3 py-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-md bg-brand-600 text-white"><BadgePercent className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-brand-800">{s.coupon.code} applied</span><span className="block text-xs text-ink-2">You save {formatINR(s.coupon_discount)}</span></span>
                    <button type="button" onClick={removeCoupon} disabled={couponBusy} className="text-xs font-bold text-danger">Remove</button>
                  </div>
                ) : (
                  <ul className="mt-2 divide-y divide-dashed divide-line">
                    {coupons.slice(0, 3).map((c) => { const gap = c.min_order_amount - s.subtotal; const ok = !c.blocked && gap <= 0; return (
                      <li key={c.code} className={cn("flex items-center gap-3 py-3", c.blocked && "opacity-70")}>
                        <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-md", ok ? "bg-brand-600 text-white" : "bg-surface-2 text-ink-3")}>{c.blocked ? <Lock className="h-5 w-5" aria-hidden /> : <TicketPercent className="h-5 w-5" aria-hidden />}</span>
                        <span className="min-w-0 flex-1"><span className={cn("block truncate text-sm font-bold", c.blocked ? "text-ink-2" : "text-ink")}>{c.title} with {c.code}</span><span className={cn("block text-xs", ok ? "text-brand-700" : c.blocked ? "text-ink-3" : "text-saffron-700")}>{c.blocked ? c.blocked : ok ? "Tap apply to use this offer" : <>Shop for <b>{formatINR(gap)}</b> more to apply</>}</span></span>
                        {/* Not for this customer: no button at all, the reason is the line above. */}
                        {c.blocked ? <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-ink-3">Not eligible</span>
                          : <Button size="sm" variant={ok ? "outline" : "ghost"} disabled={!ok || couponBusy} onClick={() => applyCoupon(c.code)} className={cn("rounded-lg", !ok && "border border-line text-ink-3")}>{ok ? "Apply" : "Locked"}</Button>}
                      </li>); })}
                  </ul>
                )}
                {s.coupon && !s.coupon.valid ? <p className="mt-2 text-xs text-danger">{s.coupon.reason}</p> : null}
              </Card>
              ) : null}

              {/* While the shop is open the cart shows one thing: the quick delivery time. Scheduling appears once it
                  has closed (then a slot is the only way to order), or when a slot was already chosen, so it can be changed. */}
              {slots.length > 0 && (!instantOk || chosenSlot) ? (
                <Card className={cn("flex items-center gap-3 p-4", !instantOk && !chosenSlot && "border-saffron-300 bg-saffron-50")}>
                  <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-md border", chosenSlot ? "border-brand-200 bg-brand-50 text-brand-700" : "border-line bg-card text-ink")}><CalendarClock className="h-5 w-5" aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-base font-bold text-ink">{chosenSlot ? "Scheduled delivery" : "Schedule for later"}</p>
                    <p className="text-xs text-ink-2">{chosenSlot ? slotSummary(chosenSlot) : instantOk ? (etaLabel ? `Or get it now in ${etaLabel}` : "Pick a convenient slot") : "Instant delivery is unavailable right now"}</p>
                  </div>
                  <Button size="sm" variant={chosenSlot ? "outline" : "secondary"} className="rounded-lg" onClick={() => openSheet("schedule")}>{chosenSlot ? "Change" : "Schedule"}</Button>
                </Card>
              ) : null}

              <Card>
                <div className="flex items-center gap-3 border-b border-line px-4 py-3.5">
                  <span className="flex h-11 w-11 items-center justify-center rounded-md border border-line bg-card text-ink"><Clock className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1"><p className="font-display text-base font-bold text-ink">{chosenSlot ? `Delivering ${slotSummary(chosenSlot)}` : etaLabel && instantOk ? `Delivering in ${etaLabel}` : !instantOk ? (canSchedule ? "Closed now · schedule for later" : "Closed right now") : selectedAddress ? "Delivery time unavailable here" : "Add an address to see delivery time"}</p><p className="text-xs text-ink-3">{s.item_count} item{s.item_count === 1 ? "" : "s"}{selectedAddress ? ` · to ${addressTitle(selectedAddress)}` : ""}</p></div>
                </div>
                <ul className="divide-y divide-line px-4">
                  {items.map((line) => {
                    const qty = pending[line.inventory_id] ?? line.quantity;
                    const lim = packLimit(line.max_order_qty, line.stock_qty);
                    const issue = s.issues.find((i) => i.inventory_id === line.inventory_id);
                    const note = issue
                      ? issue.reason === "unavailable" ? "No longer available. Remove it to continue."
                        : issue.reason === "stock" ? (issue.available_qty > 0 ? `Only ${issue.available_qty} available. Reduce the quantity to continue.` : "Sold out. Remove it to continue.")
                        : `${lim.message}. Reduce the quantity to continue.`
                      : null;
                    return (
                    <li key={line.id} className={cn("flex items-start gap-3 py-3", issue && "opacity-90")}>
                      <Link href={`/p/${line.slug}`} onClick={closeDrawer} className="shrink-0 overflow-hidden rounded-md border border-line"><ProductImage image={line.image_url} brand={line.brand_name} productName={line.name} packSize={line.pack_label} className="h-14 w-14" sizes="56px" /></Link>
                      <div className="min-w-0 flex-1">
                        <Link href={`/p/${line.slug}`} onClick={closeDrawer} className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">{line.name}</Link>
                        <p className="text-xs text-ink-3">{qty} {qty === 1 ? "pack" : "packs"}{line.pack_label ? ` (${line.pack_label})` : ""}</p>
                        {lineOptionsText(line) ? <p className="mt-0.5 text-xs font-medium text-brand-800">{lineOptionsText(line)}</p> : null}
                        {note ? <p className="mt-0.5 text-xs font-semibold text-danger" role="status">{note}</p>
                          : qty >= lim.max ? <p className="mt-0.5 text-xs font-medium text-saffron-700">{lim.message}</p> : null}
                        {line.price_changed && line.price_at_add != null ? <p className="mt-0.5 text-xs font-medium text-info">Price {Number(line.unit_price) < Number(line.price_at_add) ? "dropped" : "changed"} from {formatINR(line.price_at_add)} to {formatINR(line.unit_price)}</p> : null}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <QuantityStepper value={qty} onChange={(v) => onQty(line, v)} min={0} max={issue ? Math.min(qty, lim.max) : lim.max} maxLabel={lim.message} size="sm" loading={line.inventory_id in pending} className="rounded-lg" />
                        <p className="tabular text-sm"><span className="mr-1 text-xs text-ink-3 line-through">{line.unit_mrp > line.unit_price ? formatINR(line.unit_mrp * line.quantity) : ""}</span><span className="font-bold text-brand-700">{formatINR(line.line_total)}</span></p>
                      </div>
                    </li>); })}
                </ul>
                <p className="border-t border-line px-4 py-3 text-center text-sm font-semibold text-ink">Forgot something? <Link href="/categories" onClick={closeDrawer} className="font-bold text-brand-700">Add More Items</Link></p>
              </Card>

              <Card>
                <div className="flex items-center gap-3 border-b border-line px-4 py-3.5">
                  <span className="flex h-11 w-11 items-center justify-center rounded-md border border-line bg-card text-ink"><ReceiptText className="h-5 w-5" /></span>
                  <p className="font-display text-base font-bold text-ink">Bill Summary</p>
                </div>
                <div className="px-4 py-1">
                  <Row label="Item Total" value={formatINR(s.subtotal)} strike={s.mrp_total > s.subtotal ? s.mrp_total : undefined} />
                  {gate.mustVerify ? null : <>
                  <Row label="Delivery Fee" value={s.delivery_fee === 0 ? <span className="font-bold text-success">FREE</span> : formatINR(s.delivery_fee)} strike={s.delivery_fee === 0 && deliveryWaived > 0 ? deliveryWaived : undefined} sub={s.referral_delivery_credit ? "Your referral reward covers standard delivery" : s.free_delivery_threshold > 0 && s.free_delivery_gap > 0 ? `Free above ${formatINR(s.free_delivery_threshold)} (Unlock by adding ${formatINR(s.free_delivery_gap)} more)` : !selectedAddress ? "Confirmed for your address" : undefined} />
                  {s.express_fee > 0 ? <Row label="Express delivery" value={formatINR(s.express_fee)} /> : null}
                  {s.coupon_discount > 0 ? <Row label={`Coupon (${s.coupon?.code})`} value={<span className="text-success">− {formatINR(s.coupon_discount)}</span>} /> : null}
                  {s.platform_fee > 0 ? <Row label="Platform fee" value={formatINR(s.platform_fee)} /> : null}
                  {s.tax > 0 ? <Row label={`GST on fees (${s.tax_rate}%)`} value={formatINR(s.tax, { precise: true })} /> : null}
                  <Row label="To Pay" value={formatINR(s.total, { precise: true })} strike={savings > 0 ? s.total + savings : undefined} strong />
                  </>}
                </div>
              </Card>

              {savings > 0 && !gate.mustVerify ? (
                <section className="rounded-2xl border border-success/30 bg-success-50 p-3">
                  <div className="flex items-center justify-between px-1 pb-3"><p className="font-display text-base font-bold text-ink">Savings on this order</p><span className="rounded-md bg-brand-600 px-2.5 py-1 text-sm font-bold text-white">{formatINR(savings)}</span></div>
                  <div className="divide-y divide-dashed divide-line rounded-xl bg-card px-3">
                    {[
                      { show: s.item_savings > 0, icon: <BadgePercent className="h-3.5 w-3.5" />, label: "Discount on MRP", value: s.item_savings },
                      { show: s.coupon_discount > 0, icon: <TicketPercent className="h-3.5 w-3.5" />, label: `Coupon ${s.coupon?.code ?? ""}`.trim(), value: s.coupon_discount },
                      { show: deliveryWaived > 0, icon: <Truck className="h-3.5 w-3.5" />, label: "FREE delivery savings", value: deliveryWaived },
                    ].filter((r) => r.show).map((r) => (
                      <div key={r.label} className="flex items-center justify-between py-2.5 text-sm">
                        <span className="flex items-center gap-2 font-medium text-ink"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-white">{r.icon}</span>{r.label}</span>
                        <span className="font-bold tabular text-ink">{formatINR(r.value)}</span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              <Card className="p-4">
                <h3 className="font-display text-base font-bold text-ink">Delivery instructions</h3>
                <Textarea value={instructions} onChange={(e) => setInstructions(e.target.value.slice(0, 200))} placeholder="e.g. Ring the bell twice, leave at hotel reception" className="mt-2" />
                {cakeInCart ? <Input label="Gift message (optional)" wrapperClassName="mt-2" value={giftMessage} onChange={(e) => setGiftMessage(e.target.value.slice(0, 150))} placeholder="e.g. Happy birthday, Asha!" hint="Ordering for someone else? Put their name and number on the address." /> : null}
              </Card>

              {suggestions.filter((p) => !items.some((i) => i.product_id === p.id)).length ? (
                <Card className="p-4">
                  <h3 className="font-display text-base font-bold text-ink">You might also like</h3>
                  <div className="scroll-x mt-3 -mx-1 px-1">{suggestions.filter((p) => !items.some((i) => i.product_id === p.id)).slice(0, 8).map((p) => <ProductCard key={p.id} product={p} signedIn={signedIn} showStore={false} className="w-[140px]" />)}</div>
                </Card>
              ) : null}
            </>
          ) : s ? (
            <>
              {/* Where it goes and when, in one card: the chosen address (Change opens the address list, which
                  also adds new ones) and the delivery time. */}
              <Card className="p-4">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">{selectedAddress ? React.createElement(TYPE_ICON[selectedAddress.type] ?? MapPin, { className: "h-5 w-5", "aria-hidden": true }) : <MapPin className="h-5 w-5" aria-hidden />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-ink-3">Deliver to</p>
                    {selectedAddress ? <>
                      <p className="truncate text-[15px] font-bold text-ink">{addressTitle(selectedAddress)} · {selectedAddress.full_name}</p>
                      <p className="line-clamp-2 text-xs leading-snug text-ink-2">{addressLine(selectedAddress)}</p>
                    </> : <p className="text-[15px] font-bold text-ink">Add a delivery address</p>}
                  </div>
                  <button type="button" onClick={() => openSheet("address")} className="tap shrink-0 rounded-lg border border-line-2 px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50">{selectedAddress ? "Change" : "Add"}</button>
                </div>
                {addressId && !s.serviceable ? <Alert tone="danger" className="mt-3">{s.service_message ?? "Sorry, Merta Deal is not available in your area yet."}</Alert> : null}
                {/* An address saved without a map pin: the rider gets no route and the customer no distance. */}
                {selectedAddress && selectedAddress.lat == null ? (
                  <div className="mt-3 flex items-center gap-3 rounded-xl bg-saffron-50 px-3 py-2.5">
                    <MapPin className="h-4 w-4 shrink-0 text-saffron-700" aria-hidden />
                    <p className="min-w-0 flex-1 text-xs leading-snug text-ink-2">This address has no map pin, so the rider can&rsquo;t see the route to you.</p>
                    <button type="button" onClick={() => { setPinFix(true); openSheet("address"); }} className="tap shrink-0 text-xs font-bold text-brand-700 underline-offset-2 hover:underline">Add exact location</button>
                  </div>
                ) : null}
                {(() => {
                  // Express is offered only where the zone supports it (admins switch it per zone); otherwise it is not shown at all.
                  // Scheduled appears only once the shop has closed for the day (or a slot is already chosen, so it can be changed).
                  const opts = ([
                    { id: "express" as const, icon: <Zap className="h-4 w-4 text-saffron-600" aria-hidden />, t: "Express", sub: instantOk ? `+${formatINR(s.express_fee || 20)}` : "Unavailable now", show: Boolean(s.zone?.express_supported), off: !instantOk },
                    { id: "standard" as const, icon: <Clock className="h-4 w-4 text-brand-600" aria-hidden />, t: "Instant Delivery", sub: instantOk ? (etaText(s.eta_min_minutes, s.eta_max_minutes, "min") ?? "Estimate at checkout") : "Unavailable now", show: true, off: !instantOk },
                    { id: "scheduled" as const, icon: <CalendarClock className="h-4 w-4 text-info" aria-hidden />, t: "Scheduled", sub: chosenSlot ? slotSummary(chosenSlot)! : "Pick a slot", show: slots.length > 0 && (!instantOk || deliveryType === "scheduled"), off: false },
                  ]).filter((o) => o.show);
                  // One way to deliver: a plain line, not a single button to press.
                  if (opts.length === 1 && opts[0].id === "standard") return (
                    <p className="mt-3 flex items-center gap-2 border-t border-dashed border-line pt-3 text-sm text-ink-2"><Clock className="h-4 w-4 text-brand-600" aria-hidden /><span><b className="text-ink">Instant delivery</b>{instantOk ? ` · arrives in ${opts[0].sub}` : " · unavailable now"}</span></p>
                  );
                  return (
                    <div className="mt-3 grid gap-2 border-t border-dashed border-line pt-3" style={{ gridTemplateColumns: `repeat(${opts.length}, minmax(0, 1fr))` }}>
                      {opts.map((o) => (
                        <button key={o.id} type="button" disabled={o.off} aria-pressed={deliveryType === o.id} onClick={() => (o.id === "scheduled" ? openSheet("schedule") : setDeliveryType(o.id))} className={cn("min-h-11 rounded-xl border p-2.5 text-left disabled:opacity-50", deliveryType === o.id ? "border-brand-600 bg-brand-50" : "border-line bg-card")}>
                          <span className="flex items-center gap-1.5 text-sm font-bold text-ink">{o.icon}{o.t}</span><span className="block text-[11px] text-ink-3">{o.sub}</span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
                {deliveryType === "scheduled" ? <div className="mt-3 flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2.5 text-sm"><span className="font-medium text-ink">{chosenSlot ? slotSummary(chosenSlot) : "No slot picked yet"}</span><button type="button" onClick={() => openSheet("schedule")} className="font-bold text-brand-700">{chosenSlot ? "Change" : "Pick a slot"}</button></div> : null}
              </Card>

              {/* Two ways to pay for now (owner, 26 Nov 2026): a UPI QR code to scan right after ordering (the
                  existing pay-before-packing flow, setting upi_pay_now_enabled) and cash or UPI to the rider.
                  Card / net banking appear only once Razorpay is set up; the wallet is not offered for now. */}
              <section aria-label="Payment method">
                <h3 className="mb-2 px-1 font-display text-base font-bold text-ink">Payment method</h3>
                <div className="space-y-2.5" role="radiogroup" aria-label="Payment method">
                  {razorpayEnabled || upi?.payNow ? <PayOption current={payment} onPick={setPayment} id="upi" icon={<QrCode className="h-5 w-5" />} title={razorpayEnabled ? "UPI" : "Pay via QR Code"} badge={razorpayEnabled ? undefined : "NEW"} sub={razorpayEnabled ? "Pay securely in the next step" : "Scan with any UPI app right after ordering. We pack once it's paid."} /> : null}
                  {codEnabled ? <PayOption current={payment} onPick={setPayment} id="cod" icon={<Banknote className="h-5 w-5" />} title={upi ? "Pay by Cash / UPI on delivery" : "Pay by Cash on delivery"} sub="Pay the rider when your order arrives" /> : null}
                  {razorpayEnabled ? <PayOption current={payment} onPick={setPayment} id="card" icon={<CreditCard className="h-5 w-5" />} title="Credit or debit card" sub="Visa, Mastercard, RuPay & more" /> : null}
                  {razorpayEnabled ? <PayOption current={payment} onPick={setPayment} id="netbanking" icon={<Landmark className="h-5 w-5" />} title="Net banking" sub="All major banks" /> : null}
                </div>
              </section>
            </>
          ) : null}
        </div>

        {/* Footer CTA */}
        {!empty && s ? (
          <div className="border-t border-line bg-card px-3 pt-3" style={{ paddingBottom: "calc(var(--safe-bottom) + 12px)" }}>
            {step === "cart" ? (
              <>
                {gate.cartBlocker && selectedAddress ? <Alert tone="warning" className="mb-2">{gate.cartBlocker}</Alert> : null}
                {!gate.cartBlocker && selectedAddress && !gate.unserved && items.some((l) => l.price_changed) ? <Alert tone="info" className="mb-2">Some prices changed since you added these items. The bill above uses today&rsquo;s prices.</Alert> : null}
                {!instantOk && !chosenSlot && selectedAddress && !gate.unserved && !gate.mustVerify
                  ? <Button size="lg" fullWidth className="h-13 rounded-xl text-base" onClick={() => openSheet("schedule")}>Select delivery options</Button>
                  : <Button size="lg" fullWidth className="h-13 rounded-xl text-base" disabled={gate.ctaDisabled} onClick={() => void gate.proceed()}>{gate.ctaLabel}</Button>}
                {gate.mustVerify ? <p className="mt-2 text-center text-[11px] text-ink-3">Sign in with your mobile number and the code we text you. Your cart is kept.</p>
                  : gate.needsLogin && selectedAddress && !gate.unserved ? <p className="mt-2 text-center text-[11px] text-ink-3">You&rsquo;ll sign in with your mobile number before paying. Your cart and address are kept.</p> : null}
              </>
            ) : (
              <>
                {payBlocker ? <Alert tone="warning" className="mb-2">{payBlocker}</Alert> : null}
                <Button size="lg" fullWidth className="h-13 rounded-xl text-base" loading={placing} disabled={Boolean(payBlocker)} onClick={() => setConfirming(true)}>{ONLINE.includes(payment) && razorpayEnabled ? `Pay ${formatINR(s.total, { precise: true })}` : `Place order · ${formatINR(s.total, { precise: true })}`}</Button>
                <p className="mt-2 text-center text-[11px] text-ink-3">{payment === "upi" && !razorpayEnabled ? "You'll see the QR code to pay right after placing the order." : payment === "cod" ? "Pay the rider when it arrives. The delivery code comes after the order is placed." : "Delivery OTP will be shared after the order is placed."}</p>
              </>
            )}
          </div>
        ) : null}
      </aside>
      {sheets}
    </div>,
    document.body,
  );
}
