-- 0077: the delivery OTP goes out when the rider taps "Complete order" (24 Dec 2026, owner).
--
-- Before: the OTP was asked for the moment the rider marked "reached the customer". The owner wants the
-- money first: the rider confirms the payment (cash on delivery), then taps Complete order, and only that
-- tap sends the OTP to the customer; the rider then types it and the delivery completes.
--
-- Setting delivery_otp_send_on_complete (on = the new order of things; off = as before, sent on arrival).
-- With it on, rider_mark_arrived only records the arrival, and rider_request_delivery_otp makes the one
-- request per delivery, after the same checks verify_delivery_otp makes about the money and the photo.
-- Nothing else about the code changes (0059 / 0063): made and checked on the server, never returned to the
-- rider; resend, expiry, tries and the customer's own "show OTP" are untouched.
--
-- Pure ASCII. Safe to run twice.

insert into public.settings (key, value, "group", label, description, is_public) values
  ('delivery_otp_send_on_complete', 'true', 'delivery', 'Send the delivery OTP when the rider taps Complete order',
   'On: the rider first confirms the payment, then taps Complete order, and the OTP goes to the customer at that moment. Off: the OTP goes out as soon as the rider marks that they reached the customer.', false)
on conflict (key) do nothing;

-- The 0059 function with one change: reaching the customer asks for the OTP only while the setting is off.
create or replace function public.rider_mark_arrived(p_assignment_id uuid, p_where text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare dp public.delivery_partners; a public.delivery_assignments; o public.orders;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  select * into a from public.delivery_assignments where id = p_assignment_id for update;
  if a.id is null or dp.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  select * into o from public.orders where id = a.order_id;
  if p_where = 'pickup' then
    if a.status <> 'accepted' then raise exception 'INVALID_STATE: %', a.status; end if;
    if a.arrived_pickup_at is null then
      update public.delivery_assignments set arrived_pickup_at = now() where id = a.id;
      perform public.notify_admins('rider_arrived', 'Rider at the pickup point for ' || o.order_number, 'Hand over the bag and scan the label (or let the rider scan it).', jsonb_build_object('order_id', o.id, 'assignment_id', a.id));
    end if;
  elsif p_where = 'customer' then
    if a.status <> 'picked_up' then raise exception 'INVALID_STATE: %', a.status; end if;
    if a.arrived_customer_at is null then update public.delivery_assignments set arrived_customer_at = now() where id = a.id; end if;
    -- 0059: one code request per assignment, however often this is called.
    -- 0077: not here while the OTP waits for the rider's "Complete order" tap.
    if not public.get_setting_bool('delivery_otp_send_on_complete', false) then
      perform public._delivery_otp_request(a.id, 'arrival');
    end if;
  else raise exception 'INVALID_PLACE'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.rider_mark_arrived(uuid, text) from public, anon;
grant execute on function public.rider_mark_arrived(uuid, text) to authenticated;

-- The rider's "Complete order" tap: asks for the delivery OTP, once per delivery. Refusals come back as an
-- answer (never an exception) with the same codes verify_delivery_otp uses, and use none of the code tries:
--   CASH_NOT_CONFIRMED  cash on delivery without the rider's collection confirmation
--   PAYMENT_PENDING     an online order the database does not hold as paid / authorised
--   PROOF_REQUIRED      the delivery photo is required and missing
--   INVALID_STATE       the delivery is not with this rider at the customer any more
-- A second tap changes nothing ('already'); a new OTP after that is rider_resend_delivery_otp, as before.
create or replace function public.rider_request_delivery_otp(p_assignment_id uuid, p_cash_collected boolean default false, p_upi_collected boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare dp public.delivery_partners; a public.delivery_assignments; o public.orders; v_requests int; v_new boolean;
  v_cash boolean := coalesce(p_cash_collected, false); v_upi boolean := coalesce(p_upi_collected, false);
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into a from public.delivery_assignments where id = p_assignment_id for update;
  if a.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  select * into o from public.orders where id = a.order_id;
  if a.status <> 'picked_up' or o.id is null or o.status <> 'out_for_delivery' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'reason', 'This delivery is not at the customer with you any more.');
  end if;

  -- The money first: the same two tests verify_delivery_otp makes.
  if o.payment_method <> 'cod' and o.payment_status not in ('paid', 'authorized') then
    return jsonb_build_object('ok', false, 'code', 'PAYMENT_PENDING',
      'reason', 'The online payment for this order is not confirmed. Do not hand over the order; call Merta Deal support.');
  end if;
  if o.payment_method = 'cod' and v_cash and v_upi then
    return jsonb_build_object('ok', false, 'needs_cash', true, 'code', 'CASH_NOT_CONFIRMED', 'reason', 'Choose either cash or UPI.');
  end if;
  if o.payment_method = 'cod' and not v_cash and not v_upi then
    return jsonb_build_object('ok', false, 'needs_cash', true, 'code', 'CASH_NOT_CONFIRMED', 'reason', 'Confirm that you received the payment first.');
  end if;
  -- The photo, where one is required.
  if public.get_setting_bool('delivery_photo_required', false) and not public._delivery_proof_ok(a.id) then
    return jsonb_build_object('ok', false, 'code', 'PROOF_REQUIRED', 'needs_proof', true, 'reason', 'Take a photo of the delivered order first.');
  end if;

  -- The tap is made at the door: an arrival that was never recorded is recorded now.
  if a.arrived_customer_at is null then update public.delivery_assignments set arrived_customer_at = now() where id = a.id; end if;

  select s.sms_requests into v_requests from public.order_secrets s where s.order_id = o.id and s.otp_assignment_id = a.id;
  if coalesce(v_requests, 0) > 0 then return jsonb_build_object('ok', true, 'already', true); end if;
  v_new := public._delivery_otp_request(a.id, 'complete');
  return jsonb_build_object('ok', true, 'requested', coalesce(v_new, false));
end $$;
revoke all on function public.rider_request_delivery_otp(uuid, boolean, boolean) from public, anon;
grant execute on function public.rider_request_delivery_otp(uuid, boolean, boolean) to authenticated;

-- "Sending OTP..." must not sit for a minute when the site already knows the SMS cannot go (24 Dec 2026).
-- delivery_otp_record is for the service role only; when the site has no usable service-role key, or no
-- approved SMS template, a waiting request stayed 'pending' until the 60-second rule called it failed, on the
-- rider's screen and the customer's. This lets the site say so at once with the rider's own session:
-- only the rider on the delivery, only a request still 'pending' (never one claimed for sending, or sent),
-- and only ever towards "not sent". Nothing is made, revealed or sent here.
create or replace function public.rider_delivery_otp_unsent(p_assignment_id uuid, p_status text default 'unavailable')
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare dp public.delivery_partners; a public.delivery_assignments; sec public.order_secrets;
  v_status text := case when p_status = 'failed' then 'failed' else 'unavailable' end;
  v_note text := 'The site could not send the SMS (no usable server key or SMS template).';
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into a from public.delivery_assignments where id = p_assignment_id;
  if a.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  select * into sec from public.order_secrets where order_id = a.order_id for update;
  if sec.order_id is null or sec.otp_assignment_id is distinct from a.id or sec.sms_status is distinct from 'pending' then
    return jsonb_build_object('ok', false, 'status', sec.sms_status);
  end if;
  update public.order_secrets
  set sms_status = v_status, sms_status_at = now(), sms_error = v_note,
      sms_code_hash = null, sms_code_salt = null, sms_expires_at = null
  where order_id = a.order_id;
  perform public._delivery_otp_log(sec.sms_notification_id, v_status, null, v_note);
  perform public._delivery_otp_event(a.order_id, a.id, 'sms_' || v_status, 'rider', jsonb_build_object('error', v_note, 'via', 'rider_session'));
  return jsonb_build_object('ok', true, 'status', v_status);
end $$;
revoke all on function public.rider_delivery_otp_unsent(uuid, text) from public, anon;
grant execute on function public.rider_delivery_otp_unsent(uuid, text) to authenticated;
