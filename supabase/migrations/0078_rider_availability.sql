-- 0078: a rider cannot go offline in the middle of a delivery (24 Dec 2026, owner's audit brief).
--
-- Before: the Online switch worked at any time. A rider holding an order could switch off; the app said
-- "You're offline. Your delivery continues." and the admin saw an offline rider carrying an order.
--
-- 1. Going offline is refused while the rider holds an accepted or collected order (ACTIVE_DELIVERIES),
--    in rider_set_online and, for a direct write to the row, in a trigger. Staff and the system are not
--    stopped (suspending a rider, the stale-rider sweep, which already skips a rider on a delivery).
--    Setting rider_offline_blocked_on_delivery (on) is the switch for the rule.
-- 2. "Go offline after current deliveries": delivery_partners.offline_after_deliveries, set only through
--    rider_set_offline_after. While it is on the rider gets no new offers (automatic, preferred or by hand),
--    cannot accept one, keeps the deliveries in hand, and is switched offline by the database the moment the
--    last of them is delivered, handed back or cancelled.
-- 3. Assignment rules tightened where they were looser than the automatic dispatch: a rider must be active
--    and online to accept; an admin cannot hand an order to an offline, finishing or full rider.
--
-- Pure ASCII. Safe to run twice.

alter table public.delivery_partners add column if not exists offline_after_deliveries boolean not null default false;
alter table public.delivery_partners add column if not exists offline_after_at timestamptz;

insert into public.settings (key, value, "group", label, description, is_public) values
  ('rider_offline_blocked_on_delivery', 'true', 'delivery', 'Riders cannot go offline during a delivery',
   'On: a rider holding an accepted or collected order cannot switch offline; they can choose to go offline after their current deliveries. Off: the switch works at any time, as before.', false)
on conflict (key) do nothing;

-- A direct write to the row (the table lets a rider update their own row) keeps the same rule, and the
-- "after deliveries" choice can only be changed through the functions below.
create or replace function public.delivery_partners_availability_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin_or_service() then return new; end if;
  if coalesce(current_setting('md.rider_availability', true), '') <> 'rpc' then
    new.offline_after_deliveries := old.offline_after_deliveries;
    new.offline_after_at := old.offline_after_at;
  end if;
  if old.is_online and not new.is_online
     and public.get_setting_bool('rider_offline_blocked_on_delivery', true)
     and exists (select 1 from public.delivery_assignments a where a.rider_id = new.id and a.status in ('accepted', 'picked_up')) then
    raise exception 'ACTIVE_DELIVERIES: You have active deliveries. Complete all deliveries before going offline.';
  end if;
  return new;
end $$;
drop trigger if exists delivery_partners_availability_guard_trg on public.delivery_partners;
create trigger delivery_partners_availability_guard_trg before update on public.delivery_partners
  for each row execute function public.delivery_partners_availability_guard();

-- The Online switch. Offline: the rider's open offers are closed first (an accept that is in flight either
-- finished before this and is counted below, or finds its offer closed), then the rule is checked; a refusal
-- undoes the closing. Going offline also ends an "after deliveries" choice.
create or replace function public.rider_set_online(p_online boolean, p_lat double precision default null, p_lng double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare dp public.delivery_partners; v_active int;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid() for update;
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  if dp.status <> 'active' and p_online then raise exception 'RIDER_NOT_ACTIVE'; end if;
  if not p_online then
    update public.delivery_assignments set status = 'expired', responded_at = coalesce(responded_at, now()) where rider_id = dp.id and status = 'offered';
    select count(*) into v_active from public.delivery_assignments where rider_id = dp.id and status in ('accepted', 'picked_up');
    if v_active > 0 and public.get_setting_bool('rider_offline_blocked_on_delivery', true) then
      raise exception 'ACTIVE_DELIVERIES: You have active deliveries. Complete all deliveries before going offline.';
    end if;
  end if;
  perform set_config('md.rider_availability', 'rpc', true);
  update public.delivery_partners set is_online = p_online, last_seen_at = now(),
    offline_after_deliveries = case when p_online then offline_after_deliveries else false end,
    offline_after_at = case when p_online then offline_after_at else null end,
    current_lat = coalesce(p_lat, current_lat), current_lng = coalesce(p_lng, current_lng),
    last_location_at = case when p_lat is not null then now() else last_location_at end
  where id = dp.id;
  perform set_config('md.rider_availability', '', true);
  -- Online: pick up any waiting order. Offline: the orders this rider was offered go to whoever is left.
  perform public.dispatch_pending();
  return jsonb_build_object('ok', true, 'is_online', p_online,
    'offline_after', case when p_online then dp.offline_after_deliveries else false end);
end $$;
revoke all on function public.rider_set_online(boolean, double precision, double precision) from public, anon;
grant execute on function public.rider_set_online(boolean, double precision, double precision) to authenticated;

-- "Go offline after current deliveries". On: no new offers from now, the open ones are closed and their
-- orders offered to others; with nothing in hand the rider is simply offline. Off: back to taking requests.
-- Safe to repeat.
create or replace function public.rider_set_offline_after(p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare dp public.delivery_partners; v_active int; v_on boolean := coalesce(p_on, false);
begin
  select * into dp from public.delivery_partners where user_id = auth.uid() for update;
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  perform set_config('md.rider_availability', 'rpc', true);
  if not v_on then
    update public.delivery_partners set offline_after_deliveries = false, offline_after_at = null, last_seen_at = now() where id = dp.id;
    perform set_config('md.rider_availability', '', true);
    if dp.offline_after_deliveries and dp.is_online then perform public.dispatch_pending(); end if;
    return jsonb_build_object('ok', true, 'is_online', dp.is_online, 'offline_after', false);
  end if;
  if not dp.is_online then
    perform set_config('md.rider_availability', '', true);
    return jsonb_build_object('ok', true, 'is_online', false, 'offline_after', false);
  end if;
  update public.delivery_assignments set status = 'expired', responded_at = coalesce(responded_at, now()) where rider_id = dp.id and status = 'offered';
  select count(*) into v_active from public.delivery_assignments where rider_id = dp.id and status in ('accepted', 'picked_up');
  if v_active = 0 then
    update public.delivery_partners set is_online = false, offline_after_deliveries = false, offline_after_at = null, last_seen_at = now() where id = dp.id;
  else
    update public.delivery_partners set offline_after_deliveries = true, offline_after_at = coalesce(offline_after_at, now()), last_seen_at = now() where id = dp.id;
  end if;
  perform set_config('md.rider_availability', '', true);
  perform public.dispatch_pending();
  return jsonb_build_object('ok', true, 'is_online', v_active > 0, 'offline_after', v_active > 0, 'active', v_active);
end $$;
revoke all on function public.rider_set_offline_after(boolean) from public, anon;
grant execute on function public.rider_set_offline_after(boolean) to authenticated;

-- The last delivery in hand is over (delivered, handed back, cancelled): a rider who asked for it goes offline.
create or replace function public._rider_offline_after_done()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if old.status in ('accepted', 'picked_up') and new.status not in ('accepted', 'picked_up')
     and not exists (select 1 from public.delivery_assignments a where a.rider_id = new.rider_id and a.id <> new.id and a.status in ('accepted', 'picked_up')) then
    perform set_config('md.rider_availability', 'rpc', true);
    update public.delivery_partners set is_online = false, offline_after_deliveries = false, offline_after_at = null
    where id = new.rider_id and offline_after_deliveries
    returning user_id into v_user;
    perform set_config('md.rider_availability', '', true);
    if v_user is not null then
      update public.delivery_assignments set status = 'expired', responded_at = coalesce(responded_at, now()) where rider_id = new.rider_id and status = 'offered';
      perform public.notify_user(v_user, 'rider_offline', 'You are offline now',
        'Your deliveries are done, so you were set offline as you asked. Go online again when you are ready for requests.', '{}'::jsonb);
    end if;
  end if;
  return null;
end $$;
revoke all on function public._rider_offline_after_done() from public, anon, authenticated;
drop trigger if exists delivery_assignments_offline_after_trg on public.delivery_assignments;
create trigger delivery_assignments_offline_after_trg after update of status on public.delivery_assignments
  for each row execute function public._rider_offline_after_done();

-- The functions below are their current bodies (0073, 0068, 0051) with the lines marked 0078 added:
-- a finishing rider is not offered anything, an accept needs an active, online, not-finishing rider and
-- locks the rider's row, and a manual assign keeps the same rules as the automatic dispatch.
create or replace function public._preferred_riders_note(p_order_id uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select string_agg(coalesce(pr.full_name, 'Rider') || ' ' ||
    case
      when dp.id is null then 'is no longer a rider'
      when dp.status <> 'active' then 'is not active'
      when exists (select 1 from public.delivery_assignments a where a.rider_id = dp.id and a.order_id = p_order_id and a.status = 'rejected') then 'declined'
      when exists (select 1 from public.delivery_assignments a where a.rider_id = dp.id and a.order_id = p_order_id and a.dispatch_source = 'preferred' and a.status = 'expired') then 'did not answer'
      when not dp.is_online then 'is offline'
      when dp.offline_after_deliveries then 'is finishing and going offline'
      when public._rider_active_count(dp.id) >= greatest(1, public.get_setting_num('rider_max_active_orders', 1))::int then 'is busy'
      else 'could not be offered it'
    end, ', ' order by x.pos)
  from unnest(public._preferred_rider_ids()) with ordinality as x(rid, pos)
  left join public.delivery_partners dp on dp.id = x.rid
  left join public.profiles pr on pr.id = dp.user_id;
$$;

revoke all on function public._preferred_riders_note(uuid) from public, anon, authenticated;

create or replace function public.auto_dispatch(p_order_id uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare o public.orders; r record; p record; v_id uuid; v_first uuid; v_dist numeric; v_pp jsonb := public.pickup_point();
  v_lat double precision := (v_pp ->> 'lat')::double precision; v_lng double precision := (v_pp ->> 'lng')::double precision; v_city uuid := (v_pp ->> 'city_id')::uuid;
  v_window int := greatest(1, public.get_setting_num('dispatch_no_rider_alert_minutes', 5))::int;
  v_all boolean := public.get_setting_bool('dispatch_offer_all_riders', false);
  v_timeout numeric := public.get_setting_num('dispatch_offer_timeout_seconds', 180);
  v_max int := greatest(1, public.get_setting_num('rider_max_active_orders', 1))::int;
  v_radius numeric := public.get_setting_num('dispatch_radius_km', 8);
  v_count int := 0; v_online int; v_busy int; v_busy_list text; v_body text;
  v_pref uuid[] := '{}'::uuid[]; v_pref_secs numeric; v_pref_note text; v_first_general boolean;
begin
  select * into o from public.orders where id = p_order_id for update;
  if o.status not in ('ready_for_pickup') then return null; end if;
  update public.delivery_assignments set status = 'expired' where status = 'offered' and expires_at < now();
  if exists (select 1 from public.delivery_assignments where order_id = o.id and status in ('offered','accepted','picked_up')) then return null; end if;

  v_dist := public.haversine_km(v_lat, v_lng, o.delivery_lat, o.delivery_lng);

  -- 0073: preferred riders first, in their configured order, one at a time. A preferred rider must be
  -- active, online and below rider_max_active_orders (orders on hand plus requests still open); the distance
  -- rule does not apply to them, because the shop chose them by name. Each gets one preferred request per
  -- order: after a decline or a timeout the next one is tried, then the general dispatch below.
  if public.get_setting_bool('dispatch_preferred_enabled', true) then v_pref := public._preferred_rider_ids(); end if;
  if cardinality(v_pref) > 0 then
    select dp.id, dp.user_id, x.pos into p
    from unnest(v_pref) with ordinality as x(rid, pos)
    join public.delivery_partners dp on dp.id = x.rid
    where dp.status = 'active' and dp.is_online and not dp.offline_after_deliveries
      and (dp.city_id is null or v_city is null or dp.city_id = v_city)
      and public._rider_active_count(dp.id)
          + (select count(*) from public.delivery_assignments a where a.rider_id = dp.id and a.status = 'offered') < v_max
      and not exists (select 1 from public.delivery_assignments a where a.rider_id = dp.id and a.order_id = o.id
                      and (a.status = 'rejected' or a.dispatch_source = 'preferred'))
    order by x.pos limit 1;
    if p.id is not null then
      v_pref_secs := public.get_setting_num('dispatch_preferred_offer_seconds', 0);
      insert into public.delivery_assignments (order_id, rider_id, status, expires_at, pickup_lat, pickup_lng, drop_lat, drop_lng, distance_km, earning, cod_amount, dispatch_source, dispatch_rank)
      values (o.id, p.id, 'offered', now() + make_interval(secs => case when v_pref_secs >= 15 then v_pref_secs else v_timeout end),
              v_lat, v_lng, o.delivery_lat, o.delivery_lng, round(v_dist::numeric, 2), o.rider_earning,
              case when o.payment_method = 'cod' then o.total else 0 end, 'preferred', p.pos::int)
      returning id into v_id;
      perform public._notify_rider_offer(p.user_id, o.id, o.order_number, v_id, 'New delivery request',
        format(U&'Pickup from %s \00B7 %s \00B7 Earn \20B9%s', coalesce(v_pp ->> 'name', 'Merta Deal'), case when v_dist is null then 'distance not known' else round(v_dist::numeric,1) || ' km' end, to_char(o.rider_earning,'FM9999990')));
      perform public.audit('dispatch.preferred_offer', 'orders', o.id::text, null,
        jsonb_build_object('order_number', o.order_number, 'assignment_id', v_id, 'rider_id', p.id, 'position', p.pos));
      if o.exception = 'no_rider' then perform public._set_exception(o.id, null); end if;
      return v_id;
    end if;
    v_pref_note := public._preferred_riders_note(o.id);
    v_first_general := not exists (select 1 from public.delivery_assignments a where a.order_id = o.id and a.dispatch_source = 'auto');
  end if;

  for r in
    select dp.*, public.haversine_km(dp.current_lat, dp.current_lng, v_lat, v_lng) as dist
    from public.delivery_partners dp
    where dp.status = 'active' and dp.is_online and not dp.offline_after_deliveries
      and dp.current_lat is not null
      and (dp.city_id is null or v_city is null or dp.city_id = v_city)
      and public.haversine_km(dp.current_lat, dp.current_lng, v_lat, v_lng) <= v_radius
      -- 0068: a rider is skipped only once they hold rider_max_active_orders orders. Nearest-first mode also
      -- skips a rider holding an open offer.
      and public._rider_active_count(dp.id) < v_max
      and (v_all or not exists (select 1 from public.delivery_assignments a where a.rider_id = dp.id and a.status = 'offered'))
      and not exists (select 1 from public.delivery_assignments a where a.rider_id = dp.id and a.order_id = o.id and a.status = 'rejected')
    -- A rider with nothing on hand first, then the nearest.
    order by public._rider_active_count(dp.id) asc, dist asc, dp.rating_avg desc
  loop
    insert into public.delivery_assignments (order_id, rider_id, status, expires_at, pickup_lat, pickup_lng, drop_lat, drop_lng, distance_km, earning, cod_amount, dispatch_source)
    values (o.id, r.id, 'offered', now() + make_interval(secs => v_timeout),
            v_lat, v_lng, o.delivery_lat, o.delivery_lng, round(v_dist::numeric, 2), o.rider_earning,
            case when o.payment_method = 'cod' then o.total else 0 end, 'auto')
    returning id into v_id;
    v_first := coalesce(v_first, v_id);
    v_count := v_count + 1;
    perform public._notify_rider_offer(r.user_id, o.id, o.order_number, v_id, 'New delivery request',
      format(U&'Pickup from %s \00B7 %s \00B7 Earn \20B9%s', coalesce(v_pp ->> 'name', 'Merta Deal'), case when v_dist is null then 'distance not known' else round(v_dist::numeric,1) || ' km' end, to_char(o.rider_earning,'FM9999990')));
    exit when not v_all;
  end loop;

  -- 0073: the first time an order goes past the preferred list, say why (once per order).
  if v_count > 0 and v_first_general then
    perform public.audit('dispatch.preferred_fallback', 'orders', o.id::text, null,
      jsonb_build_object('order_number', o.order_number, 'preferred', v_pref_note, 'offered_to', v_count));
  end if;

  if v_count = 0 then
    if o.exception is distinct from 'no_rider' and o.exception is distinct from 'delivery_failed' then perform public._set_exception(o.id, 'no_rider'); end if;
    if not exists (select 1 from public.notifications x where x.type = 'dispatch_no_rider' and x.data ->> 'order_id' = o.id::text
                   and x.created_at > now() - make_interval(mins => v_window)) then
      -- Say which case it is, with names, so the shop knows what to do.
      select count(*) into v_online from public.delivery_partners dp where dp.status = 'active' and dp.is_online;
      select count(*), string_agg(coalesce(pr.full_name, 'Rider') || ' (' || held.orders || ')', ', ' order by pr.full_name)
        into v_busy, v_busy_list
        from public.delivery_partners dp
        left join public.profiles pr on pr.id = dp.user_id
        cross join lateral (select string_agg(xo.order_number, ', ' order by xa.created_at) as orders, count(*) as n
                            from public.delivery_assignments xa join public.orders xo on xo.id = xa.order_id
                            where xa.rider_id = dp.id and xa.status in ('accepted','picked_up')) held
        where dp.status = 'active' and dp.is_online and held.n >= v_max;
      v_body := case
        when v_online = 0 then 'No rider is online right now. It is offered automatically when one goes online, or assign one from the order page.'
        when v_busy >= v_online then format('All %s online %s busy: %s. It is offered as soon as one is free. If an order is stuck with a rider, open it and tap Unassign rider.',
          v_online, case when v_online = 1 then 'rider is' else 'riders are' end, v_busy_list)
        else format('%s online %s free but not within %s km of the warehouse or not sharing GPS%s. Assign one from the order page, or it is offered when one comes in range.',
          v_online - v_busy, case when v_online - v_busy = 1 then 'rider is' else 'riders are' end, v_radius,
          case when v_busy > 0 then format('; busy: %s', v_busy_list) else '' end)
      end;
      if v_pref_note is not null then v_body := 'Preferred riders: ' || v_pref_note || '. ' || v_body; end if;
      perform public.audit('dispatch.no_rider', 'orders', o.id::text, null,
        jsonb_build_object('order_number', o.order_number, 'online', v_online, 'busy', v_busy, 'preferred', v_pref_note));
      perform public.notify_admins('dispatch_no_rider', 'No free rider for ' || o.order_number, v_body,
        jsonb_build_object('order_id', o.id, 'order_number', o.order_number));
    end if;
    return null;
  end if;
  if o.exception = 'no_rider' then perform public._set_exception(o.id, null); end if;
  return v_first;
end $function$;

create or replace function public.rider_respond_assignment(p_assignment_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare a public.delivery_assignments; dp public.delivery_partners; o public.orders; v_next uuid; v_q jsonb;
  v_max int := greatest(1, public.get_setting_num('rider_max_active_orders', 1))::int;
begin
  -- 0078: the rider's row is locked first, so an accept and a change of availability never cross.
  select * into dp from public.delivery_partners where user_id = auth.uid() for update;
  select * into a from public.delivery_assignments where id = p_assignment_id for update;
  if a.id is null or dp.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  -- Safe to retry (0050): a repeated answer after a lost response reports what already happened instead of failing.
  if p_accept and a.status in ('accepted','picked_up','delivered') then
    return jsonb_build_object('ok', true, 'status', a.status, 'already', true, 'earning', a.earning);
  end if;
  if not p_accept and a.status = 'rejected' then return jsonb_build_object('ok', true, 'status', 'rejected', 'already', true); end if;
  if a.status = 'expired' then
    -- Offer-everyone mode closes the other offers the moment one rider accepts: a late tap learns it was taken, not merely expired.
    if exists (select 1 from public.delivery_assignments where order_id = a.order_id and id <> a.id and status in ('accepted','picked_up','delivered')) then
      return jsonb_build_object('ok', false, 'status', 'taken', 'error', 'OFFER_TAKEN');
    end if;
    return jsonb_build_object('ok', false, 'status', 'expired', 'error', 'OFFER_EXPIRED');
  end if;
  if a.status <> 'offered' then raise exception 'INVALID_STATE: %', a.status; end if;
  if a.expires_at < now() then
    update public.delivery_assignments set status = 'expired', responded_at = now() where id = a.id;
    v_next := public.auto_dispatch(a.order_id);
    return jsonb_build_object('ok', false, 'status', 'expired', 'error', 'OFFER_EXPIRED', 'reassigned_to', v_next);
  end if;
  select * into o from public.orders where id = a.order_id for update;
  if p_accept then
    -- Offer-everyone mode: another rider may have accepted this order a moment ago.
    if exists (select 1 from public.delivery_assignments where order_id = o.id and id <> a.id and status in ('accepted','picked_up')) then
      update public.delivery_assignments set status = 'expired', responded_at = now() where id = a.id;
      return jsonb_build_object('ok', false, 'status', 'taken', 'error', 'OFFER_TAKEN');
    end if;
    -- 0078: only a rider who is active, online and not finishing up may take a new order.
    if dp.status <> 'active' then raise exception 'RIDER_NOT_ACTIVE'; end if;
    if not dp.is_online then raise exception 'RIDER_OFFLINE: Go online to accept delivery requests.'; end if;
    if dp.offline_after_deliveries then raise exception 'RIDER_FINISHING: You chose to go offline after your current deliveries. Cancel that to accept new requests.'; end if;
    -- 0068: up to rider_max_active_orders orders at once.
    if public._rider_active_count(dp.id) >= v_max then raise exception 'ALREADY_ON_DELIVERY'; end if;
    v_q := public.rider_pay_quote(o.id);
    update public.delivery_assignments set status = 'accepted', responded_at = now(),
      earning = (v_q ->> 'amount')::numeric, quoted_breakdown = v_q, quoted_at = now(), rate_card_id = (v_q ->> 'rate_card_id')::uuid where id = a.id;
    -- Withdraw the same order's other open offers (offer-everyone mode); their riders simply see it disappear.
    update public.delivery_assignments set status = 'expired', responded_at = now() where order_id = o.id and id <> a.id and status = 'offered';
    perform public._set_order_status(o.id, 'rider_assigned', null);
    -- A rider now holds the order: the no-rider / failed-delivery flag no longer applies (0050).
    if o.exception in ('no_rider', 'delivery_failed') then perform public._set_exception(o.id, null); end if;
    perform public.notify_admins('rider_assigned', 'Rider assigned for ' || o.order_number, 'A delivery partner is on the way to pick it up.', jsonb_build_object('order_id', o.id));
    return jsonb_build_object('ok', true, 'status', 'accepted', 'earning', (v_q ->> 'amount')::numeric);
  else
    update public.delivery_assignments set status = 'rejected', responded_at = now() where id = a.id;
    v_next := public.auto_dispatch(o.id);
    return jsonb_build_object('ok', true, 'status', 'rejected', 'reassigned_to', v_next);
  end if;
end $function$;

create or replace function public.admin_assign_rider(p_order_id uuid, p_rider_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare o public.orders; dp public.delivery_partners; v_id uuid; v_dist numeric; v_pp jsonb := public.pickup_point();
  v_lat double precision := (v_pp ->> 'lat')::double precision; v_lng double precision := (v_pp ->> 'lng')::double precision;
  v_timeout numeric := public.get_setting_num('dispatch_offer_timeout_seconds', 180);
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into o from public.orders where id = p_order_id for update;
  -- A rider is only sent for a packed bag (0050): assigning earlier left orders stuck at rider_assigned with nothing to collect.
  if o.status <> 'ready_for_pickup' then raise exception 'INVALID_STATE: %', o.status; end if;
  if exists (select 1 from public.delivery_assignments where order_id = o.id and status in ('accepted','picked_up')) then raise exception 'ALREADY_ASSIGNED'; end if;
  select * into dp from public.delivery_partners where id = p_rider_id and status = 'active' for update;
  if dp.id is null then raise exception 'RIDER_NOT_FOUND'; end if;
  -- 0078: the same rules the automatic dispatch keeps. Nothing is assigned to a rider who cannot take it.
  if not dp.is_online then raise exception 'RIDER_OFFLINE: This rider is offline. Ask them to go online first.'; end if;
  if dp.offline_after_deliveries then raise exception 'RIDER_FINISHING: This rider is finishing their deliveries and going offline.'; end if;
  if public._rider_active_count(dp.id) >= greatest(1, public.get_setting_num('rider_max_active_orders', 1))::int then
    raise exception 'RIDER_FULL: This rider already holds the most orders a rider may carry.';
  end if;
  update public.delivery_assignments set status = 'cancelled', responded_at = coalesce(responded_at, now()) where order_id = o.id and status = 'offered';
  v_dist := public.haversine_km(v_lat, v_lng, o.delivery_lat, o.delivery_lng);
  insert into public.delivery_assignments (order_id, rider_id, status, expires_at, pickup_lat, pickup_lng, drop_lat, drop_lng, distance_km, earning, cod_amount, note)
  values (o.id, dp.id, 'offered', now() + make_interval(secs => v_timeout), v_lat, v_lng, o.delivery_lat, o.delivery_lng, round(v_dist::numeric,2), o.rider_earning,
          case when o.payment_method = 'cod' then o.total else 0 end, 'Assigned by admin')
  returning id into v_id;
  if o.exception in ('no_rider', 'delivery_failed') then perform public._set_exception(o.id, null); end if;
  perform public._notify_rider_offer(dp.user_id, o.id, o.order_number, v_id, 'New delivery request (admin)',
    format(U&'Pickup from %s \00B7 Earn \20B9%s', coalesce(v_pp ->> 'name', 'Merta Deal'), to_char(o.rider_earning,'FM9999990')));
  perform public.audit('dispatch.manual_assign', 'orders', o.id::text, null, jsonb_build_object('rider_id', dp.id));
  return v_id;
end $$;

create or replace function public.admin_live_riders()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_max int := greatest(1, public.get_setting_num('rider_max_active_orders', 1))::int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', dp.id, 'user_id', dp.user_id, 'name', pr.full_name, 'phone', pr.phone, 'avatar_url', pr.avatar_url,
      'vehicle_type', dp.vehicle_type, 'vehicle_number', dp.vehicle_number, 'rating_avg', dp.rating_avg,
      'lat', dp.current_lat, 'lng', dp.current_lng, 'last_location_at', dp.last_location_at,
      'busy', n.cnt > 0,
      'active_count', n.cnt,
      'can_take', dp.is_online and n.cnt < v_max and not dp.offline_after_deliveries,
      'is_online', dp.is_online,
      'finishing', dp.is_online and dp.offline_after_deliveries,
      'last_seen_at', dp.last_seen_at,
      'current_order', (select jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', a.status)
                        from public.delivery_assignments a join public.orders o on o.id = a.order_id
                        where a.rider_id = dp.id and a.status in ('accepted','picked_up') order by a.created_at desc limit 1)
    ) order by dp.last_location_at desc nulls last), '[]'::jsonb)
    from public.delivery_partners dp join public.profiles pr on pr.id = dp.user_id
    cross join lateral (select public._rider_active_count(dp.id) as cnt) n
    -- 0078: a rider who still holds an order stays on the board even when they are not online.
    where dp.status = 'active' and (dp.is_online or n.cnt > 0));
end $function$;
