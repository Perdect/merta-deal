-- 0075_rider_payment_state.sql
-- The rider app worded every order that is not cash on delivery as "Paid. Nothing to collect.", because
-- rider_assignments() told it the payment METHOD and nothing about the payment itself. An online order
-- whose payment is still pending or has failed looked paid until the last step, where
-- verify_delivery_otp refuses it (PAYMENT_PENDING).
--
-- This adds two read-only fields to the order the rider already receives:
--   payment_status     the order's own payment_status (pending, authorized, paid, failed, refunded, ...)
--   payment_confirmed  true only for an online order the database holds as paid or authorised: the exact
--                      test verify_delivery_otp makes. Never true for cash on delivery.
-- Nothing else changes: the body below is 0051's, character for character, plus those two lines (checked
-- against the live function on 24 Dec 2026). No rider can set either value: payments are written only by
-- the payment routes, the Razorpay webhook and the admin UPI confirmation, as before.
-- Re-runnable. Pure ASCII.

create or replace function public.rider_assignments(p_status text[] default array['offered','accepted','picked_up'])
returns jsonb language plpgsql security definer set search_path = public as $$
declare dp public.delivery_partners; v_pp jsonb := public.pickup_point();
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  update public.delivery_assignments set status = 'expired' where rider_id = dp.id and status = 'offered' and expires_at < now();
  -- Heartbeat (0050): every poll of the rider app records that it is open, so a quiet rider can be set offline.
  update public.delivery_partners set last_seen_at = now() where id = dp.id;
  -- An active rider who is online picks up any packed order still waiting for a rider.
  if dp.status = 'active' and dp.is_online then perform public.dispatch_pending(); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'status', a.status, 'offered_at', a.offered_at, 'expires_at', a.expires_at, 'responded_at', a.responded_at,
      'picked_up_at', a.picked_up_at, 'delivered_at', a.delivered_at, 'distance_km', a.distance_km, 'earning', a.earning, 'cod_amount', a.cod_amount,
      'arrived_pickup_at', a.arrived_pickup_at, 'arrived_customer_at', a.arrived_customer_at, 'handover_method', a.handover_method,
      'pickup_lat', a.pickup_lat, 'pickup_lng', a.pickup_lng,
      'drop_lat', case when x.live then a.drop_lat else round(a.drop_lat::numeric, 3)::double precision end,
      'drop_lng', case when x.live then a.drop_lng else round(a.drop_lng::numeric, 3)::double precision end,
      'order', jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', o.status, 'total', o.total, 'item_count', o.item_count,
        'payment_method', o.payment_method,
        -- 0075: what the database holds about the money, so the rider app never words a payment on a guess.
        -- payment_confirmed is the same test verify_delivery_otp applies before it completes an online order.
        'payment_status', o.payment_status,
        'payment_confirmed', (o.payment_method <> 'cod' and o.payment_status in ('paid', 'authorized')),
        'delivery_instructions', case when x.live then o.delivery_instructions end,
        'address', case when x.live then o.address_snapshot
                        else jsonb_strip_nulls(jsonb_build_object('area', o.address_snapshot ->> 'area', 'city', o.address_snapshot ->> 'city', 'pincode', o.address_snapshot ->> 'pincode')) end,
        'promised_at', o.promised_at, 'created_at', o.created_at),
      'pickup', jsonb_build_object('name', coalesce(v_pp ->> 'name', 'Merta Deal'), 'phone', v_pp ->> 'phone', 'address_line1', v_pp ->> 'address_line1', 'area', v_pp ->> 'area',
                                   'lat', a.pickup_lat, 'lng', a.pickup_lng),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('name', oi.product_name, 'quantity', oi.quantity, 'pack_label', oi.pack_label, 'eggless', oi.eggless, 'cake_message', oi.cake_message)), '[]'::jsonb) from public.order_items oi where oi.order_id = o.id)
    ) order by a.created_at desc), '[]'::jsonb)
    from public.delivery_assignments a
    cross join lateral (select a.status in ('accepted','picked_up') as live) x
    join public.orders o on o.id = a.order_id
    where a.rider_id = dp.id and a.status::text = any(p_status));
end $$;
-- `create or replace` keeps the function's existing grants; none are changed here.
