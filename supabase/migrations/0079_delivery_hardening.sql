-- 0079: delivery flow hardening (24 Dec 2026, owner's audit brief). Found by reading the live database:
--
-- 1. Two internal functions were callable by any visitor: _set_order_status (any order could be set to
--    delivered or cancelled with no OTP, photo, cash record or stock change) and _handle_refund_on_cancel.
--    get_setting(text) returned non-public settings to anyone. cancel_order / mark_order_completed let a
--    signed-out caller pass the owner check (auth.uid() is null). All closed here; the functions that call
--    them are SECURITY DEFINER and keep working.
-- 2. Admin sessions could write orders and payments rows straight to the table, past every rule. The app
--    never does (it calls functions), so the two policies go.
-- 3. A rider could write is_online, last_seen_at and their position straight to their own row (fake
--    location, "always online", never slept). Those columns now change only through the app's functions.
-- 4. Every GPS fix and app check-in wrote a full before/after audit row for the rider (13,000 rows, 20 MB
--    of a 95 MB database on 24 Dec). The audit now skips changes that touch nothing but those columns.
-- 5. An online order with a part refund (an item was short) could never be completed by the rider, and a
--    cash order whose total is 0 asked for a cash tick the app has no tile for.
-- 6. "Can't complete this delivery": safe to repeat, two more reasons (vehicle breakdown, emergency), and
--    an order handed back before it was collected simply goes to another rider with nothing said to the
--    customer. After a failed attempt (the rider has the bag) the order is no longer re-offered by itself:
--    a person decides, as the alert already says (setting delivery_failed_auto_redispatch, off).
-- 7. rider_before_sign_out: signing out with nothing in hand sets the rider offline; signing out while
--    holding an order changes nothing about the order, is audited and tells the admins.
-- 8. A rider holding an order who goes quiet (no app check-in, no GPS) for rider_unreachable_minutes is
--    flagged once per silence: orders.exception = 'rider_unreachable', an admin notification, an
--    order_sla_events row. The flag clears by itself when the rider is heard again or the delivery ends.
-- 9. Customers no longer read the rider's whole row (licence, Aadhaar digits, earnings) or a finished
--    delivery's location trail; order_tracking (definer) gives them what the tracking screen shows.
--
-- Pure ASCII. Safe to run twice. Needs 0078.

-- ---------------------------------------------------------------------------
-- 1. Internal functions are not for clients
-- ---------------------------------------------------------------------------
revoke all on function public._set_order_status(uuid, public.order_status, text) from public, anon, authenticated;
revoke all on function public._handle_refund_on_cancel(uuid) from public, anon, authenticated;
revoke all on function public.get_setting(text) from public, anon, authenticated;
revoke all on function public.cancel_order(uuid, text) from public, anon;
grant execute on function public.cancel_order(uuid, text) to authenticated, service_role;
revoke all on function public.mark_order_completed(uuid) from public, anon;
grant execute on function public.mark_order_completed(uuid) to authenticated, service_role;
revoke all on function public.auto_dispatch(uuid) from public, anon;
grant execute on function public.auto_dispatch(uuid) to authenticated, service_role;
revoke all on function public.record_rider_location(double precision, double precision, double precision, double precision, double precision) from public, anon;
grant execute on function public.record_rider_location(double precision, double precision, double precision, double precision, double precision) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Orders and payments change only through functions
-- ---------------------------------------------------------------------------
drop policy if exists orders_admin_update on public.orders;
drop policy if exists payments_admin on public.payments;

-- ---------------------------------------------------------------------------
-- 3. A rider's availability and position are written by the app's functions only
-- ---------------------------------------------------------------------------
-- SECURITY INVOKER on purpose: inside the SECURITY DEFINER functions (rider_set_online, record_rider_location,
-- rider_assignments, the sweeps) current_user is the function owner; on a write sent straight to the table it
-- is the API role. Staff edits from the admin screens are let through.
create or replace function public.delivery_partners_direct_write_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not public.is_admin() then
    new.is_online := old.is_online;
    new.current_lat := old.current_lat;
    new.current_lng := old.current_lng;
    new.last_location_at := old.last_location_at;
    new.last_seen_at := old.last_seen_at;
    new.offline_after_deliveries := old.offline_after_deliveries;
    new.offline_after_at := old.offline_after_at;
  end if;
  return new;
end $$;
drop trigger if exists delivery_partners_direct_write_guard_trg on public.delivery_partners;
create trigger delivery_partners_direct_write_guard_trg before update on public.delivery_partners
  for each row execute function public.delivery_partners_direct_write_guard();

-- ---------------------------------------------------------------------------
-- 4. The audit trail skips heartbeats and GPS fixes
-- ---------------------------------------------------------------------------
drop trigger if exists delivery_partners_audit on public.delivery_partners;
drop trigger if exists delivery_partners_audit_update on public.delivery_partners;
create trigger delivery_partners_audit after insert or delete on public.delivery_partners
  for each row execute function public.audit_row_change();
create trigger delivery_partners_audit_update after update on public.delivery_partners
  for each row
  when ((to_jsonb(old) - '{current_lat,current_lng,last_location_at,last_seen_at,updated_at}'::text[])
        is distinct from (to_jsonb(new) - '{current_lat,current_lng,last_location_at,last_seen_at,updated_at}'::text[]))
  execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- 5. Small corrections inside live functions
-- ---------------------------------------------------------------------------
-- The live body is read, one exact line is replaced, and the function is created again (rights kept).
-- A line that is not found stops the migration; a line already replaced is left alone.
create or replace function public._migration_patch_fn(p_fn regprocedure, p_find text, p_put text)
returns void language plpgsql as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  if position(p_put in v_def) > 0 then return; end if;
  v_n := (length(v_def) - length(replace(v_def, p_find, ''))) / length(p_find);
  if v_n <> 1 then raise exception '0079: expected one place to change in %, found %', p_fn, v_n; end if;
  execute replace(v_def, p_find, p_put);
end $$;

-- An online order with a part refund is still paid: the rider may complete it.
select public._migration_patch_fn('public._verify_delivery_otp_core(uuid, text, boolean, boolean)'::regprocedure,
  $f$if o.payment_method <> 'cod' and o.payment_status not in ('paid', 'authorized') then$f$,
  $f$if o.payment_method <> 'cod' and o.payment_status not in ('paid', 'authorized', 'partially_refunded') then$f$);
select public._migration_patch_fn('public.rider_request_delivery_otp(uuid, boolean, boolean)'::regprocedure,
  $f$if o.payment_method <> 'cod' and o.payment_status not in ('paid', 'authorized') then$f$,
  $f$if o.payment_method <> 'cod' and o.payment_status not in ('paid', 'authorized', 'partially_refunded') then$f$);
select public._migration_patch_fn('public.rider_assignments(text[])'::regprocedure,
  $f$'payment_confirmed', (o.payment_method <> 'cod' and o.payment_status in ('paid', 'authorized')),$f$,
  $f$'payment_confirmed', (o.payment_method <> 'cod' and o.payment_status in ('paid', 'authorized', 'partially_refunded')),$f$);
-- A cash order with nothing to pay needs no cash tick.
select public._migration_patch_fn('public._verify_delivery_otp_core(uuid, text, boolean, boolean)'::regprocedure,
  $f$if o.payment_method = 'cod' and not v_cash and not v_upi then$f$,
  $f$if o.payment_method = 'cod' and coalesce(o.total, 0) > 0 and not v_cash and not v_upi then$f$);
select public._migration_patch_fn('public.rider_request_delivery_otp(uuid, boolean, boolean)'::regprocedure,
  $f$if o.payment_method = 'cod' and not v_cash and not v_upi then$f$,
  $f$if o.payment_method = 'cod' and coalesce(o.total, 0) > 0 and not v_cash and not v_upi then$f$);
-- A refund is "in full" against what was paid, not against a total an item exception already reduced.
select public._migration_patch_fn('public.mark_refund_processed(uuid, text, numeric, jsonb)'::regprocedure,
  $f$case when p_amount >= o.total then 'refunded'$f$,
  $f$case when p_amount >= pay.amount then 'refunded'$f$);
-- After a failed attempt the bag is with the first rider: no automatic re-offer unless the owner wants it
-- (setting delivery_failed_auto_redispatch, off). Staff sending it out again (auto_dispatch) is unchanged.
insert into public.settings (key, value, "group", label, description, is_public) values
  ('delivery_failed_auto_redispatch', 'false', 'delivery', 'Offer a failed delivery to riders again by itself',
   'Off: after a rider reports that a delivery could not be completed, the order waits under Delivery problems until staff send it out again or cancel it (the first rider still has the bag). On: it is offered to riders again within a minute, as before.', false)
on conflict (key) do nothing;
select public._migration_patch_fn('public.dispatch_pending()'::regprocedure,
  $f$    where o.status = 'ready_for_pickup'
$f$,
  $f$    where o.status = 'ready_for_pickup'
      and (o.exception is distinct from 'delivery_failed' or public.get_setting_bool('delivery_failed_auto_redispatch', false))
$f$);
drop function public._migration_patch_fn(regprocedure, text, text);

-- ---------------------------------------------------------------------------
-- 6. "Can't complete this delivery"
-- ---------------------------------------------------------------------------
alter table public.delivery_assignments add column if not exists failure_reason text;
alter table public.delivery_assignments add column if not exists failed_at timestamptz;

create or replace function public.rider_report_failed_delivery(p_assignment_id uuid, p_reason text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare dp public.delivery_partners; a public.delivery_assignments; o public.orders; v_label text;
  v_note text := nullif(trim(coalesce(p_note, '')), ''); v_comp numeric := 0; v_had_bag boolean; v_name text;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into a from public.delivery_assignments where id = p_assignment_id for update;
  if a.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  -- The same report again (a second tap, a retry after a lost answer): it already went through.
  if a.failed_at is not null and a.status in ('cancelled', 'rejected') then
    return jsonb_build_object('ok', true, 'already', true, 'order_status', (select status from public.orders where id = a.order_id));
  end if;
  if a.status not in ('accepted', 'picked_up') then raise exception 'INVALID_STATE: %', a.status; end if;
  v_label := case p_reason
    when 'customer_unreachable' then 'Customer not reachable'
    when 'address_problem' then 'Address wrong or not found'
    when 'customer_refused' then 'Customer refused the order'
    when 'vehicle_breakdown' then 'Vehicle breakdown'
    when 'emergency' then 'Emergency'
    when 'other' then 'Other'
    else null end;
  if v_label is null then raise exception 'INVALID_REASON'; end if;
  if p_reason = 'other' and (v_note is null or length(v_note) < 5) then raise exception 'REASON_REQUIRED'; end if;
  if v_note is not null and length(v_note) > 300 then v_note := left(v_note, 300); end if;
  v_had_bag := a.status = 'picked_up';
  select * into o from public.orders where id = a.order_id for update;
  select coalesce(nullif(trim(full_name), ''), 'The rider') into v_name from public.profiles where id = dp.user_id;

  if not v_had_bag then
    -- Handed back before collecting: the order never left the shop. It goes to another rider (never back
    -- to this one: a rejected row keeps them out), and the customer is told nothing.
    update public.delivery_assignments set status = 'rejected', responded_at = coalesce(responded_at, now()),
      failure_reason = v_label || coalesce(': ' || v_note, ''), failed_at = now() where id = a.id;
    if o.status = 'rider_assigned' then
      perform public._set_order_status(o.id, 'ready_for_pickup', 'The rider handed the order back before collecting it: ' || v_label || coalesce(' (' || v_note || ')', '') || '.');
    end if;
    perform public.notify_admins('delivery_failed', 'Rider handed back ' || o.order_number || ' before collecting',
      format('%s: %s%s. The order is still at the shop and is being offered to another rider.', coalesce(v_name, 'The rider'), v_label, coalesce(' (' || v_note || ')', '')),
      jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'released', true));
    perform public.audit('delivery.released', 'orders', o.id::text, null, jsonb_build_object('assignment_id', a.id, 'rider_id', dp.id, 'reason', p_reason, 'note', v_note));
    perform public.auto_dispatch(o.id);
    return jsonb_build_object('ok', true, 'released', true, 'order_status', (select status from public.orders where id = o.id), 'compensation', 0);
  end if;

  update public.delivery_assignments set status = 'cancelled', failure_reason = v_label || coalesce(': ' || v_note, ''), failed_at = now() where id = a.id;
  if o.status in ('rider_assigned', 'out_for_delivery') then
    perform public._set_order_status(o.id, 'ready_for_pickup', 'Delivery attempt failed: ' || v_label || coalesce(' (' || v_note || ')', '') || '. The rider has the order.');
  end if;
  perform public._set_exception(o.id, 'delivery_failed');
  v_comp := public._rider_compensation(a.id, 'failed_attempt');
  perform public.notify_user(o.user_id, 'delivery_failed', 'We couldn''t deliver order ' || o.order_number,
    format('Our delivery partner could not complete the delivery (%s). We will contact you to arrange it again.', lower(v_label)), jsonb_build_object('order_id', o.id));
  perform public.notify_admins('delivery_failed', 'Delivery failed: ' || o.order_number,
    format('%s: %s%s. The rider has the order: call the rider, then send it out again or cancel it.', coalesce(v_name, 'The rider'), v_label, coalesce(' (' || v_note || ')', '')),
    jsonb_build_object('order_id', o.id, 'order_number', o.order_number));
  perform public.audit('delivery.failed', 'orders', o.id::text, null, jsonb_build_object('assignment_id', a.id, 'rider_id', dp.id, 'reason', p_reason, 'note', v_note, 'compensation', v_comp));
  return jsonb_build_object('ok', true, 'order_status', (select status from public.orders where id = o.id), 'compensation', v_comp);
end $$;
revoke all on function public.rider_report_failed_delivery(uuid, text, text) from public, anon;
grant execute on function public.rider_report_failed_delivery(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Signing out of the rider app
-- ---------------------------------------------------------------------------
create or replace function public.rider_before_sign_out()
returns jsonb language plpgsql security definer set search_path = public as $$
declare dp public.delivery_partners; v_active int; v_orders text; v_name text;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid() for update;
  if dp.id is null then return jsonb_build_object('ok', true, 'active', 0, 'went_offline', false); end if;
  select count(*), string_agg(o.order_number, ', ' order by a.created_at) into v_active, v_orders
  from public.delivery_assignments a join public.orders o on o.id = a.order_id
  where a.rider_id = dp.id and a.status in ('accepted', 'picked_up');
  if v_active = 0 then
    if dp.is_online then
      update public.delivery_assignments set status = 'expired', responded_at = coalesce(responded_at, now()) where rider_id = dp.id and status = 'offered';
      perform set_config('md.rider_availability', 'rpc', true);
      update public.delivery_partners set is_online = false, offline_after_deliveries = false, offline_after_at = null where id = dp.id;
      perform set_config('md.rider_availability', '', true);
      perform public.dispatch_pending();
    end if;
    return jsonb_build_object('ok', true, 'active', 0, 'went_offline', dp.is_online);
  end if;
  -- Holding an order: nothing about it changes here. Staff are told, once per ten minutes.
  if not exists (select 1 from public.audit_logs l where l.action = 'rider.signed_out_on_delivery' and l.entity_id = dp.id::text and l.created_at > now() - interval '10 minutes') then
    select coalesce(nullif(trim(full_name), ''), 'A rider') into v_name from public.profiles where id = dp.user_id;
    perform public.audit('rider.signed_out_on_delivery', 'delivery_partners', dp.id::text, null, jsonb_build_object('active', v_active, 'orders', v_orders));
    perform public.notify_admins('rider_unreachable', coalesce(v_name, 'A rider') || ' signed out while on a delivery',
      format('Still assigned to them: %s. Call the rider; if they cannot go on, unassign or cancel from the order page.', v_orders),
      jsonb_build_object('rider_id', dp.id, 'kind', 'signed_out', 'url', '/admin/riders'));
  end if;
  return jsonb_build_object('ok', true, 'active', v_active, 'went_offline', false);
end $$;
revoke all on function public.rider_before_sign_out() from public, anon;
grant execute on function public.rider_before_sign_out() to authenticated;

-- ---------------------------------------------------------------------------
-- 8. A rider on a delivery who goes quiet
-- ---------------------------------------------------------------------------
insert into public.settings (key, value, "group", label, description, is_public) values
  ('rider_unreachable_minutes', '10', 'order_timing', 'Alert when a rider on a delivery goes quiet (minutes)',
   'A rider holding an order whose app has sent no check-in and no location for this long: admins are told once and the order shows under Delivery problems until the rider is heard again. The app only reports while it is open on the rider''s screen, so keep this at 5 or more. 0 = off.', false)
on conflict (key) do nothing;

create or replace function public._flag_unreachable_riders()
returns int language plpgsql security definer set search_path = public as $$
declare v_min int := greatest(0, public.get_setting_num('rider_unreachable_minutes', 10))::int;
  v_cut timestamptz; r record; v_kind text; v_since timestamptz; n int := 0;
begin
  v_cut := now() - make_interval(mins => greatest(v_min, 1));
  -- Heard again, the delivery ended, or the check was switched off: the flag goes, the event rows stay.
  update public.orders o set exception = null, exception_at = null
  where o.exception = 'rider_unreachable' and (v_min = 0 or not exists (
    select 1 from public.delivery_assignments a join public.delivery_partners dp on dp.id = a.rider_id
    where a.order_id = o.id and a.status in ('accepted', 'picked_up')
      and greatest(dp.last_location_at, a.responded_at) < v_cut));
  if v_min = 0 then return 0; end if;
  for r in
    select a.id as aid, o.id as oid, o.order_number, o.exception, pr.full_name, pr.phone,
           greatest(dp.last_seen_at, dp.last_location_at, a.responded_at) as contact_at,
           greatest(dp.last_location_at, a.responded_at) as gps_at
    from public.delivery_assignments a
    join public.orders o on o.id = a.order_id and o.status in ('rider_assigned', 'out_for_delivery')
    join public.delivery_partners dp on dp.id = a.rider_id
    join public.profiles pr on pr.id = dp.user_id
    where a.status in ('accepted', 'picked_up') and greatest(dp.last_location_at, a.responded_at) < v_cut
  loop
    if r.contact_at < v_cut then v_kind := 'no_contact'; v_since := r.contact_at;
    else v_kind := 'no_gps'; v_since := r.gps_at; end if;
    -- One event per silence: the key holds the moment contact stopped, which stays the same until the
    -- rider is heard again.
    if public._order_sla_log(r.oid, r.order_number,
         'rider_' || v_kind || ':' || r.aid || ':' || to_char(v_since at time zone 'UTC', 'YYYYMMDDHH24MISS'),
         'rider_unreachable', 'delivery', 'notified_admins',
         jsonb_build_object('kind', v_kind, 'assignment_id', r.aid, 'last_contact_at', r.contact_at, 'last_gps_at', r.gps_at, 'minutes', v_min)) then
      perform public.notify_admins('rider_unreachable', 'No contact from the rider on ' || r.order_number,
        format('%s: %s since %s. Call %s.', coalesce(nullif(trim(r.full_name), ''), 'The rider'),
               case v_kind when 'no_contact' then 'the app has not checked in' else 'no location received' end,
               to_char(v_since at time zone 'Asia/Kolkata', 'HH12:MI AM'), coalesce(nullif(r.phone, ''), 'the rider')),
        jsonb_build_object('order_id', r.oid, 'order_number', r.order_number, 'url', '/admin/orders/' || r.oid, 'kind', v_kind));
      n := n + 1;
    end if;
    if r.exception is null then perform public._set_exception(r.oid, 'rider_unreachable'); end if;
  end loop;
  return n;
end $$;
revoke all on function public._flag_unreachable_riders() from public, anon, authenticated;

create or replace function public._orders_clear_exception_on_close()
returns trigger language plpgsql as $$
begin
  if new.status in ('delivered','completed') and new.exception in ('no_rider','delivery_failed','unattended','rider_unreachable') then new.exception := null; new.exception_at := null; end if;
  return new;
end $$;

create or replace function public.run_order_housekeeping()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_offers int; v_riders int; v_dispatched int; v_exceptions int; v_escalated int; v_unpaid int; v_quiet int; v_sla jsonb; v_err text;
begin
  if not public.is_admin_or_service() then raise exception 'FORBIDDEN'; end if;
  v_offers := public._expire_stale_offers();
  v_riders := public._sleep_stale_riders();
  v_dispatched := public.dispatch_pending();
  v_exceptions := public.expire_item_exceptions();
  v_escalated := public.escalate_unattended_orders();
  v_unpaid := public.expire_unpaid_orders(greatest(5, public.get_setting_num('payment_pending_minutes', 30))::int);
  begin
    v_quiet := public._flag_unreachable_riders();
  exception when others then
    v_quiet := -1;
  end;
  begin
    v_sla := public.order_sla_sweep();
  exception when others then
    v_err := sqlerrm;
    v_sla := jsonb_build_object('error', v_err);
    update public.order_sla_state set last_error = v_err, last_error_at = now() where id;
  end;
  return jsonb_build_object('expired_offers', v_offers, 'riders_set_offline', v_riders, 'orders_offered', v_dispatched,
    'exceptions_expired', v_exceptions, 'orders_escalated', v_escalated, 'unpaid_cancelled', v_unpaid,
    'riders_unreachable', v_quiet, 'order_timing', v_sla, 'ran_at', now());
end $$;

-- ---------------------------------------------------------------------------
-- 9. What a customer can read about a rider
-- ---------------------------------------------------------------------------
create or replace function public.can_view_rider(p_rider_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.delivery_partners dp where dp.id = p_rider_id and dp.user_id = auth.uid())
      or public.is_admin();
$$;

create or replace function public.can_view_rider_locations(p_assignment_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.delivery_assignments a join public.delivery_partners dp on dp.id = a.rider_id
    where a.id = p_assignment_id and (dp.user_id = auth.uid() or public.is_admin()
      or (a.status in ('accepted', 'picked_up') and exists (select 1 from public.orders o where o.id = a.order_id and o.user_id = auth.uid()))));
$$;
revoke all on function public.can_view_rider_locations(uuid) from public;
grant execute on function public.can_view_rider_locations(uuid) to anon, authenticated, service_role;
drop policy if exists locations_read on public.delivery_locations;
create policy locations_read on public.delivery_locations for select using (public.can_view_rider_locations(assignment_id));
