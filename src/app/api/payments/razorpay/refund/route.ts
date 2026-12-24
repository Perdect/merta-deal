import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRazorpay } from "@/lib/payments/razorpay";

export const dynamic = "force-dynamic";

/** Admin-only: ask Razorpay to refund a paid order. It is marked refunded only on Razorpay's confirmation. */
export async function POST(req: NextRequest) {
  const parsed = z.object({ orderId: z.string().uuid(), amount: z.number().positive().optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const rzp = getRazorpay(); const admin = createAdminClient();
  if (!rzp || !admin) return NextResponse.json({ error: "Razorpay keys and SUPABASE_SERVICE_ROLE_KEY are required for refunds." }, { status: 503 });
  // "*" on purpose: refund_requested_at exists only after migration 0076.
  const { data: row } = await admin.from("payments").select("*").eq("order_id", parsed.data.orderId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const payment = row as (typeof row & { refund_requested_at?: string | null }) | null;
  if (!payment?.provider_payment_id) return NextResponse.json({ error: "No captured online payment for this order" }, { status: 409 });
  // A refund already asked of Razorpay and not confirmed yet: asking again could pay the customer twice.
  if (payment.refund_requested_at) return NextResponse.json({ error: `A refund for this order is already with Razorpay (${payment.refund_id ?? "no id"}). It is marked refunded when Razorpay confirms it.` }, { status: 409 });
  const amount = parsed.data.amount ?? Number(payment.amount) - Number(payment.refund_amount);
  const refund = await rzp.payments.refund(payment.provider_payment_id, { amount: Math.round(amount * 100), notes: { merta_order_id: parsed.data.orderId } });
  // Asking for a refund is not a refund. Only Razorpay's own "processed" marks it done: here when the answer
  // already says so, otherwise from the refund.processed webhook. Until then it is recorded as requested.
  if (refund.status === "processed") {
    const { error } = await admin.rpc("mark_refund_processed", { p_order_id: parsed.data.orderId, p_refund_id: refund.id, p_amount: amount, p_raw: refund as never });
    if (error) return NextResponse.json({ error: `Razorpay refunded ${refund.id}, but it could not be recorded: ${error.message}` }, { status: 500 });
    return NextResponse.json({ ok: true, refundId: refund.id, amount, pending: false });
  }
  const { error } = await admin.rpc("mark_refund_requested" as never, { p_order_id: parsed.data.orderId, p_refund_id: refund.id, p_amount: amount, p_raw: refund } as never);
  // Before 0076 there is nowhere to record a request; the webhook still completes it.
  return NextResponse.json({ ok: true, refundId: refund.id, amount, pending: true, recorded: !error });
}
