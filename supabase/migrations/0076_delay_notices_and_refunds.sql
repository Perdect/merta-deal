-- 0076_delay_notices_and_refunds.sql
-- Two gaps left by the order-timing policy (0062) and the payment functions (0006):
--
-- 1. A customer was told when an order ran late (once, order_delayed) and when it was cancelled, but not
--    when it had been late for so long that staff were asked to decide. Now the customer gets ONE honest
--    message at that moment (its own type, order_checking; never a second "running late"): what is happening and what they can do. It promises no time.
--    It hangs off the timing log itself: order_sla_events is unique on (order, event), so the sweep can
--    run any number of times and the customer still hears once per order. Switch:
--    order_sla_customer_review_notice (group order_timing, on). An unpaid online order is left out:
--    that customer already gets the payment reminder, and "we are checking" would be the wrong next step.
--
-- 2. Refunds. mark_refund_processed() accepted anything: a cash order that never took money could be
--    marked refunded, an amount above what was paid was accepted, and the Razorpay route called it as
--    soon as a refund was REQUESTED, before Razorpay said it had gone through (the webhook then marked
--    it a second time and the customer got two "Refund processed" messages).
--    Now:
--      * mark_refund_requested() records that a refund was asked of the provider. Nothing is marked
--        refunded: payment status, order payment status and refund_required stay as they were. The
--        customer is told the refund has started, not that it is done.
--      * mark_refund_processed() refuses when no money is held for the order (NOTHING_TO_REFUND), when
--        the reference is missing (REFUND_REFERENCE_REQUIRED) and when the amount is not between 0 and
--        what was paid (INVALID_AMOUNT / REFUND_TOO_LARGE). The same reference a second time changes
--        nothing and sends nothing. It is called by the Razorpay webhook (refund.processed), by the
--        refund route only when Razorpay's own answer says "processed", and by an admin recording a
--        refund paid outside the gateway with its bank reference.
--
-- Re-runnable. Pure ASCII (the rupee sign is written as U&'\20B9').

-- ---------------------------------------------------------------------------
-- 1. The customer hears when their order needs a decision
-- ---------------------------------------------------------------------------
insert into public.settings (key, value, "group", label, description, is_public) values
  ('order_sla_customer_review_notice', 'true', 'order_timing', 'Tell the customer when their order needs a decision',
   'One message to the customer at the moment a late order is flagged for you: it says the order is much later than it should be, that your team is checking it, and that they can call or message to cancel. No new time is promised. Sent once per order. An unpaid online order gets the payment reminder instead.', false)
on conflict (key) do nothing;

create or replace function public._order_sla_customer_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare o public.orders; v_reason text := new.facts ->> 'reason';
begin
  if new.decision <> 'flagged_review' then return new; end if;
  if not public.get_setting_bool('order_sla_customer_review_notice', true) then return new; end if;
  if v_reason = 'unpaid' then return new; end if;
  select * into o from public.orders where id = new.order_id;
  if o.id is null or o.status in ('delivered', 'completed', 'cancelled', 'rejected') then return new; end if;
  -- One row per order in the same log: a second flag (another stage, or "old") inserts nothing and sends nothing.
  if public._order_sla_log(o.id, o.order_number, 'customer_review', 'customer_review', new.stage, 'notified_customer',
       jsonb_build_object('reason', v_reason, 'because', new.event_key, 'status', o.status)) then
    perform public.notify_user(o.user_id, 'order_checking', 'We are checking your order',
      format('Order %s is much later than it should be, and we are sorry. Our team is looking at it now and will contact you. If you would rather cancel, call us or message us from the order page.', o.order_number),
      jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'review', true));
  end if;
  return new;
end $$;
revoke all on function public._order_sla_customer_review() from public, anon, authenticated;

drop trigger if exists order_sla_events_customer_review_trg on public.order_sla_events;
create trigger order_sla_events_customer_review_trg after insert on public.order_sla_events
  for each row when (new.decision = 'flagged_review') execute function public._order_sla_customer_review();

-- ---------------------------------------------------------------------------
-- 2. Refunds: requested is not refunded
-- ---------------------------------------------------------------------------
alter table public.payments add column if not exists refund_requested_at timestamptz;
alter table public.payments add column if not exists refund_requested_amount numeric(10,2);
comment on column public.payments.refund_requested_at is 'When a refund was asked of the payment provider and is not confirmed yet (0076). Cleared when mark_refund_processed records the confirmation.';

create or replace function public.mark_refund_requested(p_order_id uuid, p_refund_id text, p_amount numeric, p_raw jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; pay public.payments; v_ref text := nullif(btrim(coalesce(p_refund_id, '')), '');
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  select * into pay from public.payments where order_id = p_order_id order by created_at desc limit 1 for update;
  if pay.id is null or pay.status not in ('paid', 'authorized', 'partially_refunded') then raise exception 'NOTHING_TO_REFUND'; end if;
  if v_ref is null then raise exception 'REFUND_REFERENCE_REQUIRED'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  if p_amount > pay.amount then raise exception 'REFUND_TOO_LARGE'; end if;
  if pay.refund_requested_at is not null and pay.refund_id = v_ref then return jsonb_build_object('ok', true, 'already', true); end if;
  update public.payments set refund_id = v_ref, refund_requested_at = now(), refund_requested_amount = p_amount,
    raw_response = coalesce(p_raw, raw_response) where id = pay.id;
  perform public.notify_user(o.user_id, 'refund', 'Refund started',
    format(U&'A refund of \20B9%s for order %s has been sent to your bank. We will tell you when the bank confirms it.', to_char(p_amount, 'FM9999990.00'), o.order_number),
    jsonb_build_object('order_id', o.id, 'pending', true));
  return jsonb_build_object('ok', true, 'already', false);
end $$;
revoke all on function public.mark_refund_requested(uuid, text, numeric, jsonb) from public, anon;
grant execute on function public.mark_refund_requested(uuid, text, numeric, jsonb) to authenticated, service_role;

create or replace function public.mark_refund_processed(p_order_id uuid, p_refund_id text, p_amount numeric, p_raw jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders; pay public.payments; v_ref text := nullif(btrim(coalesce(p_refund_id, '')), '');
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  select * into pay from public.payments where order_id = p_order_id order by created_at desc limit 1 for update;
  if v_ref is null then raise exception 'REFUND_REFERENCE_REQUIRED'; end if;
  -- The same confirmation again (the route and the webhook both report it): nothing changes, nobody is told twice.
  if pay.id is not null and pay.refund_id = v_ref and pay.refund_requested_at is null and pay.status in ('refunded', 'partially_refunded') then return; end if;
  -- Money must actually be held: paid online, or cash the rider collected. An unpaid or cash-due order has nothing to give back.
  if pay.id is null or pay.status not in ('paid', 'authorized', 'partially_refunded', 'cod_collected') then raise exception 'NOTHING_TO_REFUND'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  if p_amount > pay.amount then raise exception 'REFUND_TOO_LARGE'; end if;
  update public.payments set status = (case when p_amount >= amount then 'refunded' else 'partially_refunded' end)::public.payment_status,
    refund_amount = p_amount, refund_id = v_ref, refund_required = false, refund_requested_at = null, refund_requested_amount = null,
    raw_response = coalesce(p_raw, raw_response)
  where id = pay.id;
  update public.orders set payment_status = (case when p_amount >= o.total then 'refunded' else 'partially_refunded' end)::public.payment_status where id = p_order_id;
  perform public.notify_user(o.user_id, 'refund', 'Refund processed',
    format(U&'\20B9%s has been refunded for order %s. It will reflect in 5-7 working days.', to_char(p_amount, 'FM9999990.00'), o.order_number),
    jsonb_build_object('order_id', o.id));
end $$;
revoke all on function public.mark_refund_processed(uuid, text, numeric, jsonb) from public, anon;
grant execute on function public.mark_refund_processed(uuid, text, numeric, jsonb) to authenticated, service_role;
