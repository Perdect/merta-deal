-- 0068 (27 Nov 2026, owner: "riders stuck busy"): a packed order found no rider because every rider was still
-- holding an order accepted the day before and never collected, and the alert wrongly said "no online rider is
-- in range".
--   * Setting rider_max_active_orders (default 2): how many orders one rider may hold at once (accepted or picked
--     up). auto_dispatch offers an order to a rider below that count and rider_respond_assignment refuses an
--     accept above it (ALREADY_ON_DELIVERY, as before). 1 = the old one-at-a-time rule.
--   * The no-rider alert says which case it is: nobody online / every online rider is busy (named, with the
--     orders they hold) / riders free but out of range or without GPS.
--   * admin_live_riders() gives each rider active_count and can_take, so Assign rider lists a busy rider who
--     still has room.
-- Re-runnable.

insert into public.settings (key, value, "group", label, description, is_public)
values ('rider_max_active_orders', '2', 'delivery', 'Orders one rider can carry at once',
        'How many orders one rider may hold at the same time (accepted or collected, not yet delivered). New requests are offered to a rider below this number. 1 = one order at a time.', false)
on conflict (key) do nothing;

create or replace function public._rider_active_count(p_rider uuid)
returns int language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from public.delivery_assignments a where a.rider_id = p_rider and a.status in ('accepted','picked_up');
$$;
revoke all on function public._rider_active_count(uuid) from public, anon, authenticated;

create or replace function public.auto_dispatch(p_order_id uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare o public.orders; r record; v_id uuid; v_first uuid; v_dist numeric; v_pp jsonb := public.pickup_point();
  v_lat double precision := (v_pp ->> 'lat')::double precision; v_lng double precision := (v_pp ->> 'lng')::double precision; v_city uuid := (v_pp ->> 'city_id')::uuid;
  v_window int := greatest(1, public.get_setting_num('dispatch_no_rider_alert_minutes', 5))::int;
  v_all boolean := public.get_setting_bool('dispatch_offer_all_riders', false);
  v_timeout numeric := public.get_setting_num('dispatch_offer_timeout_seconds', 180);
  v_max int := greatest(1, public.get_setting_num('rider_max_active_orders', 1))::int;
  v_radius numeric := public.get_setting_num('dispatch_radius_km', 8);
  v_count int := 0; v_online int; v_busy int; v_busy_list text; v_body text;
begin
  select * into o from public.orders where id = p_order_id for update;
  if o.status not in ('ready_for_pickup') then return null; end if;
  update public.delivery_assignments set status = 'expired' where status = 'offered' and expires_at < now();
  if exists (select 1 from public.delivery_assignments where order_id = o.id and status in ('offered','accepted','picked_up')) then return null; end if;

  v_dist := public.haversine_km(v_lat, v_lng, o.delivery_lat, o.delivery_lng);
  for r in
    select dp.*, public.haversine_km(dp.current_lat, dp.current_lng, v_lat, v_lng) as dist
    from public.delivery_partners dp
    where dp.status = 'active' and dp.is_online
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
    insert into public.delivery_assignments (order_id, rider_id, status, expires_at, pickup_lat, pickup_lng, drop_lat, drop_lng, distance_km, earning, cod_amount)
    values (o.id, r.id, 'offered', now() + make_interval(secs => v_timeout),
            v_lat, v_lng, o.delivery_lat, o.delivery_lng, round(v_dist::numeric, 2), o.rider_earning,
            case when o.payment_method = 'cod' then o.total else 0 end)
    returning id into v_id;
    v_first := coalesce(v_first, v_id);
    v_count := v_count + 1;
    perform public._notify_rider_offer(r.user_id, o.id, o.order_number, v_id, 'New delivery request',
      format('Pickup from %s · %s · Earn ₹%s', coalesce(v_pp ->> 'name', 'Merta Deal'), case when v_dist is null then 'distance not known' else round(v_dist::numeric,1) || ' km' end, to_char(o.rider_earning,'FM9999990')));
    exit when not v_all;
  end loop;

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
      perform public.audit('dispatch.no_rider', 'orders', o.id::text, null, jsonb_build_object('order_number', o.order_number, 'online', v_online, 'busy', v_busy));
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
  select * into dp from public.delivery_partners where user_id = auth.uid();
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
      'can_take', n.cnt < v_max,
      'current_order', (select jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', a.status)
                        from public.delivery_assignments a join public.orders o on o.id = a.order_id
                        where a.rider_id = dp.id and a.status in ('accepted','picked_up') order by a.created_at desc limit 1)
    ) order by dp.last_location_at desc nulls last), '[]'::jsonb)
    from public.delivery_partners dp join public.profiles pr on pr.id = dp.user_id
    cross join lateral (select public._rider_active_count(dp.id) as cnt) n
    where dp.status = 'active' and dp.is_online);
end $function$;
