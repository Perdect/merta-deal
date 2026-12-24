-- 0073: preferred riders for automatic assignment (24 Dec 2026, owner).
--
-- An order is already offered to riders by auto_dispatch() the moment it becomes ready for pickup. This adds
-- an ordered list of preferred riders that is tried first, one rider at a time, with the same real offer the
-- rider must accept. When no preferred rider can take the order (or each has had its turn) the existing
-- dispatch carries on exactly as before; when nobody at all can take it the order keeps the no_rider flag
-- and the staff alert now also says what happened with each preferred rider.
--
-- Pure ASCII on purpose (symbols are U& escapes): see the pbcopy note in CLAUDE.md. Safe to run twice.

-- 1. Settings -------------------------------------------------------------------------------------------
insert into public.settings (key, value, "group", label, description, is_public) values
  ('dispatch_preferred_enabled', 'true', 'delivery', 'Offer new deliveries to preferred riders first',
   'When on, a packed order is first offered to the preferred riders, in their order, before anyone else.', false),
  ('dispatch_preferred_riders', '[]', 'delivery', 'Preferred riders (in order)',
   'Delivery partner ids, first choice first. Managed from Admin, Riders, Preferred riders.', false),
  ('dispatch_preferred_offer_seconds', '0', 'delivery', 'Seconds a preferred rider has to accept',
   'How long a preferred rider''s request stays open before the next rider is tried. 0 = the normal request time.', false)
on conflict (key) do nothing;

-- 2. Where an offer came from ----------------------------------------------------------------------------
alter table public.delivery_assignments add column if not exists dispatch_source text;
alter table public.delivery_assignments add column if not exists dispatch_rank int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'delivery_assignments_dispatch_source_check') then
    alter table public.delivery_assignments add constraint delivery_assignments_dispatch_source_check
      check (dispatch_source is null or dispatch_source in ('preferred', 'auto', 'admin'));
  end if;
end $$;
comment on column public.delivery_assignments.dispatch_source is 'How this offer was made: preferred (0073 list), auto (general dispatch), admin (manual). Null on rows from before 0073.';

-- 3. One open offer per rider and order ------------------------------------------------------------------
-- A retry, a reconnect or two sweeps at the same moment can never leave a rider with two open requests for
-- the same order. Older duplicates (none are expected) are closed first, newest kept.
update public.delivery_assignments a set status = 'expired', responded_at = coalesce(a.responded_at, now())
where a.status = 'offered'
  and exists (select 1 from public.delivery_assignments b
              where b.order_id = a.order_id and b.rider_id = a.rider_id and b.status = 'offered'
                and (b.created_at > a.created_at or (b.created_at = a.created_at and b.id > a.id)));
create unique index if not exists delivery_assignments_one_open_offer_per_rider
  on public.delivery_assignments (order_id, rider_id) where status = 'offered';

-- 4. The list, as stored -----------------------------------------------------------------------------------
create or replace function public._preferred_rider_ids()
returns uuid[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(x.rid::uuid order by x.pos), '{}'::uuid[])
  from (select s.value as v from public.settings s where s.key = 'dispatch_preferred_riders') t
  cross join lateral jsonb_array_elements_text(case when jsonb_typeof(t.v) = 'array' then t.v else '[]'::jsonb end) with ordinality as x(rid, pos)
  where x.rid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;
revoke all on function public._preferred_rider_ids() from public, anon, authenticated;

-- What each preferred rider's situation is for one order, in plain words, in list order.
create or replace function public._preferred_riders_note(p_order_id uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select string_agg(coalesce(pr.full_name, 'Rider') || ' ' ||
    case
      when dp.id is null then 'is no longer a rider'
      when dp.status <> 'active' then 'is not active'
      when exists (select 1 from public.delivery_assignments a where a.rider_id = dp.id and a.order_id = p_order_id and a.status = 'rejected') then 'declined'
      when exists (select 1 from public.delivery_assignments a where a.rider_id = dp.id and a.order_id = p_order_id and a.dispatch_source = 'preferred' and a.status = 'expired') then 'did not answer'
      when not dp.is_online then 'is offline'
      when public._rider_active_count(dp.id) >= greatest(1, public.get_setting_num('rider_max_active_orders', 1))::int then 'is busy'
      else 'could not be offered it'
    end, ', ' order by x.pos)
  from unnest(public._preferred_rider_ids()) with ordinality as x(rid, pos)
  left join public.delivery_partners dp on dp.id = x.rid
  left join public.profiles pr on pr.id = dp.user_id;
$$;
revoke all on function public._preferred_riders_note(uuid) from public, anon, authenticated;

-- 5. Dispatch ----------------------------------------------------------------------------------------------
-- Same function as 0068 with one block added before the general loop. Everything else is unchanged.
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
    where dp.status = 'active' and dp.is_online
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

-- 6. Admin: read and save the list -----------------------------------------------------------------------
create or replace function public.admin_preferred_riders()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_ids uuid[] := public._preferred_rider_ids();
  v_max int := greatest(1, public.get_setting_num('rider_max_active_orders', 1))::int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'enabled', public.get_setting_bool('dispatch_preferred_enabled', true),
    'offer_seconds', public.get_setting_num('dispatch_preferred_offer_seconds', 0),
    'normal_offer_seconds', public.get_setting_num('dispatch_offer_timeout_seconds', 180),
    'max_active', v_max,
    'riders', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', dp.id, 'name', pr.full_name, 'phone', pr.phone, 'status', dp.status, 'is_online', dp.is_online,
        'active_count', n.cnt, 'can_take', dp.status = 'active' and dp.is_online and n.cnt < v_max,
        'preferred', dp.id = any(v_ids), 'position', array_position(v_ids, dp.id))
        order by array_position(v_ids, dp.id) nulls last, pr.full_name), '[]'::jsonb)
      from public.delivery_partners dp
      left join public.profiles pr on pr.id = dp.user_id
      cross join lateral (select public._rider_active_count(dp.id) as cnt) n
      where dp.status = 'active' or dp.id = any(v_ids)));
end $function$;
revoke all on function public.admin_preferred_riders() from public, anon;
grant execute on function public.admin_preferred_riders() to authenticated;

create or replace function public.admin_set_preferred_riders(p_rider_ids uuid[], p_enabled boolean default null, p_offer_seconds int default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_ids uuid[]; v_before jsonb; v_missing uuid; v_inactive text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  -- Keep the order given, drop repeats.
  select coalesce(array_agg(x.rid order by x.first_pos), '{}'::uuid[]) into v_ids
  from (select rid, min(pos) as first_pos from unnest(coalesce(p_rider_ids, '{}'::uuid[])) with ordinality as u(rid, pos) where rid is not null group by rid) x;
  if cardinality(v_ids) > 20 then raise exception 'TOO_MANY_PREFERRED: Choose at most 20 preferred riders.'; end if;
  select u.rid into v_missing from unnest(v_ids) as u(rid) where not exists (select 1 from public.delivery_partners dp where dp.id = u.rid) limit 1;
  if v_missing is not null then raise exception 'RIDER_NOT_FOUND'; end if;
  select coalesce(pr.full_name, 'A rider') into v_inactive
  from unnest(v_ids) as u(rid) join public.delivery_partners dp on dp.id = u.rid left join public.profiles pr on pr.id = dp.user_id
  where dp.status <> 'active' limit 1;
  if v_inactive is not null then raise exception 'RIDER_NOT_ACTIVE: % is not an active rider. Activate the rider first.', v_inactive; end if;
  if p_offer_seconds is not null and (p_offer_seconds < 0 or p_offer_seconds > 900 or (p_offer_seconds > 0 and p_offer_seconds < 15)) then
    raise exception 'INVALID_OFFER_SECONDS: Use 0 for the normal time, or 15 to 900 seconds.';
  end if;

  v_before := jsonb_build_object('riders', to_jsonb(public._preferred_rider_ids()),
    'enabled', public.get_setting_bool('dispatch_preferred_enabled', true),
    'offer_seconds', public.get_setting_num('dispatch_preferred_offer_seconds', 0));

  insert into public.settings (key, value, "group", label, is_public, updated_by, updated_at)
  values ('dispatch_preferred_riders', to_jsonb(v_ids), 'delivery', 'Preferred riders (in order)', false, auth.uid(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  if p_enabled is not null then
    insert into public.settings (key, value, "group", label, is_public, updated_by, updated_at)
    values ('dispatch_preferred_enabled', to_jsonb(p_enabled), 'delivery', 'Offer new deliveries to preferred riders first', false, auth.uid(), now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  end if;
  if p_offer_seconds is not null then
    insert into public.settings (key, value, "group", label, is_public, updated_by, updated_at)
    values ('dispatch_preferred_offer_seconds', to_jsonb(p_offer_seconds), 'delivery', 'Seconds a preferred rider has to accept', false, auth.uid(), now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  end if;

  perform public.audit('dispatch.preferred_changed', 'settings', 'dispatch_preferred_riders', v_before,
    jsonb_build_object('riders', to_jsonb(v_ids), 'enabled', public.get_setting_bool('dispatch_preferred_enabled', true),
      'offer_seconds', public.get_setting_num('dispatch_preferred_offer_seconds', 0)));
  -- Orders already waiting for a rider are looked at again with the new list.
  perform public.dispatch_pending();
  return public.admin_preferred_riders();
end $function$;
revoke all on function public.admin_set_preferred_riders(uuid[], boolean, int) from public, anon;
grant execute on function public.admin_set_preferred_riders(uuid[], boolean, int) to authenticated;
