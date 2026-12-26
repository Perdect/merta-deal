-- 0083: service areas with a drawn boundary (geofence) and a stop / start switch.
--
-- Until now a delivery zone was a circle (centre + radius) and, because the address form fills the same
-- pincode in for everyone, the cart accepted any address with that pincode wherever its map pin was (only
-- the 25 km limit of 0066 stopped a far pin). This migration makes the map pin decide:
--
--   1. A zone may carry a BOUNDARY: a polygon drawn on the map (jsonb list of [lat, lng] points). With a
--      boundary the polygon decides; without one the circle decides, as before.
--   2. An address WITH a map pin is serviceable only when the pin is inside an active zone. The pincode is
--      no longer a way in for a pinned address. An address without a pin still goes by pincode, unless the
--      setting geofence_pin_required is switched on.
--   3. Where areas overlap, the SMALLEST one that contains the pin decides. So a small area drawn inside a
--      large one can be stopped (or priced) on its own.
--   4. A zone can be PAUSED: one tap stops new orders there, with an optional reason and an optional time
--      to come back by itself. Paused is not "we do not deliver here": the address stays valid, the cart
--      says delivery is paused, and nothing is cancelled. is_active = false still means the area is off.
--
-- Everything that decides serviceability already goes through find_zone (cart_summary, and through it
-- place_order; admin_confirm_wholesale_order; check_serviceability), so those keep working unchanged.
-- Nothing changes for customers until a boundary is drawn or an area is paused, except point 2.

-- ---------------------------------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------------------------------
alter table public.delivery_zones
  add column if not exists boundary jsonb,
  add column if not exists area_km2 numeric(10,3),
  add column if not exists paused_at timestamptz,
  add column if not exists paused_until timestamptz,
  add column if not exists paused_reason text,
  add column if not exists paused_by uuid references auth.users(id) on delete set null;

comment on column public.delivery_zones.boundary is 'Drawn delivery boundary: jsonb list of [lat, lng] points (3 to 300). Null = the circle (centre + radius) decides.';
comment on column public.delivery_zones.area_km2 is 'Size of the area (polygon, or the circle). Kept by trigger; where areas overlap the smallest decides.';
comment on column public.delivery_zones.paused_at is 'Set = new orders are stopped in this area (until paused_until, when that is set). Changed only by admin_pause_zone.';

insert into public.settings (key, value, "group", label, description, is_public)
values ('geofence_pin_required', 'false'::jsonb, 'delivery', 'Address must have a map pin',
  'On: an address without a map pin cannot be ordered to (the customer is asked to add the exact location). Off: an address without a pin is accepted by its pincode.', true)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------------
-- Geometry (plain SQL: PostGIS is not installed, and these polygons are a few dozen points)
-- ---------------------------------------------------------------------------------------------------

-- What is wrong with a boundary, in words; null when it is fine (or when there is none).
create or replace function public._boundary_problem(b jsonb)
returns text language plpgsql immutable set search_path = public as $$
declare n int; i int; p jsonb; lat double precision; lng double precision;
begin
  if b is null then return null; end if;
  if jsonb_typeof(b) <> 'array' then return 'The boundary must be a list of points.'; end if;
  n := jsonb_array_length(b);
  if n < 3 then return 'A boundary needs at least 3 points.'; end if;
  if n > 300 then return 'A boundary can have at most 300 points.'; end if;
  for i in 0 .. n - 1 loop
    p := b -> i;
    if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) <> 2
       or jsonb_typeof(p -> 0) <> 'number' or jsonb_typeof(p -> 1) <> 'number' then
      return 'Every boundary point must be [latitude, longitude].';
    end if;
    lat := (p ->> 0)::double precision; lng := (p ->> 1)::double precision;
    if lat < -90 or lat > 90 or lng < -180 or lng > 180 then return 'A boundary point is not a place on the map.'; end if;
  end loop;
  return null;
end $$;

-- Area of a boundary in square kilometres (shoelace on a local flat projection: exact enough for a town).
create or replace function public._boundary_area_km2(b jsonb)
returns numeric language plpgsql immutable set search_path = public as $$
declare n int := jsonb_array_length(b); i int; j int; lat0 double precision := 0; kx double precision; ky double precision := 110.574;
  s double precision := 0;
begin
  for i in 0 .. n - 1 loop lat0 := lat0 + (b -> i ->> 0)::double precision; end loop;
  lat0 := lat0 / n;
  kx := 111.320 * cos(radians(lat0));
  for i in 0 .. n - 1 loop
    j := (i + 1) % n;
    s := s + ((b -> i ->> 1)::double precision * kx) * ((b -> j ->> 0)::double precision * ky)
           - ((b -> j ->> 1)::double precision * kx) * ((b -> i ->> 0)::double precision * ky);
  end loop;
  return round((abs(s) / 2)::numeric, 3);
end $$;

-- Is the point inside the boundary? (Ray casting, even-odd rule.)
create or replace function public._point_in_boundary(p_lat double precision, p_lng double precision, b jsonb)
returns boolean language plpgsql immutable set search_path = public as $$
declare n int; i int; j int; inside boolean := false;
  yi double precision; xi double precision; yj double precision; xj double precision;
begin
  if b is null or jsonb_typeof(b) <> 'array' or p_lat is null or p_lng is null then return false; end if;
  n := jsonb_array_length(b);
  j := n - 1;
  for i in 0 .. n - 1 loop
    yi := (b -> i ->> 0)::double precision; xi := (b -> i ->> 1)::double precision;
    yj := (b -> j ->> 0)::double precision; xj := (b -> j ->> 1)::double precision;
    if ((yi > p_lat) <> (yj > p_lat)) and (p_lng < (xj - xi) * (p_lat - yi) / (yj - yi) + xi) then
      inside := not inside;
    end if;
    j := i;
  end loop;
  return inside;
end $$;

-- Does this zone cover the point: by its boundary when it has one, by its circle otherwise.
create or replace function public._zone_contains(z public.delivery_zones, p_lat double precision, p_lng double precision)
returns boolean language sql stable set search_path = public as $$
  select case when z.boundary is not null then public._point_in_boundary(p_lat, p_lng, z.boundary)
              else public.haversine_km(p_lat, p_lng, z.center_lat, z.center_lng) <= z.radius_km end;
$$;

-- Are new orders stopped in this zone right now.
create or replace function public._zone_paused(z public.delivery_zones)
returns boolean language sql stable set search_path = public as $$
  select z.paused_at is not null and (z.paused_until is null or z.paused_until > now());
$$;

-- Keeps a zone's derived figures right: a boundary is checked, and gives the zone its centre (the middle
-- of the boundary) and a radius that reaches its farthest corner, so everything that reads centre and
-- radius (lists, the old circle, distance estimates) stays sensible. A pause that is lifted takes its
-- reason and time with it.
create or replace function public._delivery_zone_derive()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_problem text; n int; i int; v_lat double precision := 0; v_lng double precision := 0; v_r double precision := 0;
begin
  if new.boundary is not null and jsonb_typeof(new.boundary) = 'null' then new.boundary := null; end if;
  v_problem := public._boundary_problem(new.boundary);
  if v_problem is not null then raise exception 'BOUNDARY_INVALID: %', v_problem; end if;
  if new.boundary is not null then
    new.area_km2 := public._boundary_area_km2(new.boundary);
    if new.area_km2 < 0.001 then raise exception 'BOUNDARY_INVALID: The area drawn is too small. Draw around the streets you deliver to.'; end if;
    if new.area_km2 > 5000 then raise exception 'BOUNDARY_INVALID: The area drawn is too large.'; end if;
    n := jsonb_array_length(new.boundary);
    for i in 0 .. n - 1 loop
      v_lat := v_lat + (new.boundary -> i ->> 0)::double precision; v_lng := v_lng + (new.boundary -> i ->> 1)::double precision;
    end loop;
    new.center_lat := round((v_lat / n)::numeric, 6); new.center_lng := round((v_lng / n)::numeric, 6);
    for i in 0 .. n - 1 loop
      v_r := greatest(v_r, public.haversine_km(new.center_lat, new.center_lng,
        (new.boundary -> i ->> 0)::double precision, (new.boundary -> i ->> 1)::double precision));
    end loop;
    new.radius_km := greatest(0.5, round(v_r::numeric, 2));
  else
    new.area_km2 := round((pi() * new.radius_km * new.radius_km)::numeric, 3);
  end if;
  if new.paused_at is null then new.paused_until := null; new.paused_reason := null; new.paused_by := null; end if;
  return new;
end $$;

drop trigger if exists delivery_zones_derive_trg on public.delivery_zones;
create trigger delivery_zones_derive_trg before insert or update on public.delivery_zones
for each row execute function public._delivery_zone_derive();

-- Existing rows get their size.
update public.delivery_zones set area_km2 = round((pi() * radius_km * radius_km)::numeric, 3) where area_km2 is null;

-- ---------------------------------------------------------------------------------------------------
-- Which zone decides for a place (paused or not)
-- ---------------------------------------------------------------------------------------------------
create or replace function public._service_zone(p_pincode text, p_lat double precision, p_lng double precision)
returns public.delivery_zones language plpgsql stable security definer set search_path = public as $$
declare z public.delivery_zones;
begin
  if p_lat is not null and p_lng is not null then
    -- A pin decides on its own. The smallest area that holds it wins, then the nearest centre.
    select zz.* into z from public.delivery_zones zz
    join public.cities c on c.id = zz.city_id and c.is_active
    where zz.is_active and public._zone_contains(zz, p_lat, p_lng)
    order by zz.area_km2 asc nulls last, public.haversine_km(p_lat, p_lng, zz.center_lat, zz.center_lng) asc
    limit 1;
    return z;
  end if;
  if p_pincode is null or public.get_setting_bool('geofence_pin_required', false) then return null; end if;
  -- No pin: the pincode is all there is. An area that is taking orders is preferred to a paused one.
  select zz.* into z from public.delivery_zones zz
  join public.cities c on c.id = zz.city_id and c.is_active
  where zz.is_active and zz.pincode = p_pincode
  order by public._zone_paused(zz) asc, zz.area_km2 asc nulls last
  limit 1;
  return z;
end $$;

-- The zone an order can be placed in: none when the place is outside every area, or its area is paused.
create or replace function public.find_zone(p_pincode text default null, p_lat double precision default null, p_lng double precision default null)
returns public.delivery_zones language plpgsql stable security definer set search_path = public as $$
declare z public.delivery_zones;
begin
  z := public._service_zone(p_pincode, p_lat, p_lng);
  if z.id is not null and public._zone_paused(z) then return null; end if;
  return z;
end $$;

-- The whole answer, with the reason in words: ok | paused | outside | pin_required.
create or replace function public.service_status(p_pincode text default null, p_lat double precision default null, p_lng double precision default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare z public.delivery_zones; v_brand text := coalesce(public.get_setting('brand_name') #>> '{}', 'Merta Deal');
  v_pin boolean := p_lat is not null and p_lng is not null;
begin
  z := public._service_zone(p_pincode, p_lat, p_lng);
  if z.id is null then
    if not v_pin and public.get_setting_bool('geofence_pin_required', false) then
      return jsonb_build_object('status', 'pin_required', 'serviceable', false,
        'message', 'Add the exact location of this address on the map, so we can check that we deliver there.');
    end if;
    return jsonb_build_object('status', 'outside', 'serviceable', false,
      'message', 'Sorry, ' || v_brand || ' does not deliver to this location yet. We are working hard to serve you.');
  end if;
  if public._zone_paused(z) then
    return jsonb_build_object('status', 'paused', 'serviceable', false,
      'zone_id', z.id, 'zone_name', z.name, 'paused_reason', z.paused_reason, 'paused_until', z.paused_until,
      'message', 'Delivery is paused in your area right now'
        || case when nullif(btrim(coalesce(z.paused_reason, '')), '') is not null then ' (' || btrim(z.paused_reason) || ')' else '' end || '. '
        || case when z.paused_until is not null
             then 'It is expected back by ' || btrim(to_char(z.paused_until at time zone 'Asia/Kolkata', 'FMHH12:MI am')) || '.'
             else 'Please try again in a while.' end);
  end if;
  return jsonb_build_object('status', 'ok', 'serviceable', true, 'zone_id', z.id, 'zone_name', z.name);
end $$;

-- Same answer as before for a place that can be served, plus `status`; the reason when it cannot.
create or replace function public.check_serviceability(p_pincode text default null, p_lat double precision default null, p_lng double precision default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s jsonb; z public.delivery_zones; c public.cities;
begin
  s := public.service_status(p_pincode, p_lat, p_lng);
  if s ->> 'status' <> 'ok' then return s; end if;
  select * into z from public.delivery_zones where id = (s ->> 'zone_id')::uuid;
  select * into c from public.cities where id = z.city_id;
  return jsonb_build_object(
    'serviceable', true, 'status', 'ok',
    'zone_id', z.id, 'zone_name', z.name, 'area', z.area, 'pincode', z.pincode,
    'city', c.name, 'city_slug', c.slug,
    'delivery_fee', z.delivery_fee, 'min_order_amount', z.min_order_amount,
    'free_delivery_threshold', z.free_delivery_threshold,
    'eta_min_minutes', z.eta_min_minutes, 'eta_max_minutes', z.eta_max_minutes,
    'express_supported', z.express_supported
  );
end $$;

-- What the shop's maps draw: every area that is switched on, with its shape and whether it is paused.
create or replace function public.service_areas()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', z.id, 'name', z.name, 'boundary', z.boundary,
    'center_lat', z.center_lat, 'center_lng', z.center_lng, 'radius_km', z.radius_km,
    'paused', public._zone_paused(z), 'paused_reason', case when public._zone_paused(z) then z.paused_reason end,
    'paused_until', case when public._zone_paused(z) then z.paused_until end
  ) order by z.area_km2 desc nulls first, z.name), '[]'::jsonb)
  from public.delivery_zones z join public.cities c on c.id = z.city_id and c.is_active
  where z.is_active;
$$;

-- ---------------------------------------------------------------------------------------------------
-- The cart says why (paused, or pin needed) instead of always "not available in your area"
-- ---------------------------------------------------------------------------------------------------
create or replace function public._migration_patch_fn(p_fn regprocedure, p_find text, p_put text)
returns void language plpgsql as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  if position(p_put in v_def) > 0 then return; end if;
  v_n := (length(v_def) - length(replace(v_def, p_find, ''))) / length(p_find);
  if v_n <> 1 then raise exception '0083: expected one place to change in %, found %', p_fn, v_n; end if;
  execute replace(v_def, p_find, p_put);
end $$;
do $$
declare f regprocedure;
begin
  select p.oid::regprocedure into f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'cart_summary';
  perform public._migration_patch_fn(f,
    $f$v_msg := 'Sorry, ' || coalesce(public.get_setting('brand_name') #>> '{}', 'Merta Deal') || ' is not available in your area yet.';$f$,
    $f$v_msg := public.service_status(v_addr.pincode, v_addr.lat, v_addr.lng) ->> 'message';$f$);
end $$;
drop function public._migration_patch_fn(regprocedure, text, text);

-- ---------------------------------------------------------------------------------------------------
-- Staff: draw, stop, start
-- ---------------------------------------------------------------------------------------------------

-- Set (or, with null, remove) an area's boundary.
create or replace function public.admin_set_zone_boundary(p_zone_id uuid, p_boundary jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare z public.delivery_zones; v_before jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into z from public.delivery_zones where id = p_zone_id for update;
  if z.id is null then raise exception 'ZONE_NOT_FOUND'; end if;
  v_before := jsonb_build_object('boundary', z.boundary, 'center_lat', z.center_lat, 'center_lng', z.center_lng, 'radius_km', z.radius_km);
  update public.delivery_zones set boundary = case when p_boundary is null or jsonb_typeof(p_boundary) = 'null' then null else p_boundary end, updated_at = now()
  where id = p_zone_id returning * into z;
  perform public.audit('zone.boundary_changed', 'delivery_zones', p_zone_id::text, v_before,
    jsonb_build_object('boundary', z.boundary, 'center_lat', z.center_lat, 'center_lng', z.center_lng, 'radius_km', z.radius_km, 'area_km2', z.area_km2));
  return jsonb_build_object('id', z.id, 'area_km2', z.area_km2, 'points', case when z.boundary is null then 0 else jsonb_array_length(z.boundary) end);
end $$;

-- A new area from a drawn boundary. Fee, free-delivery amount and delivery time start from the shop's
-- settings and can be changed afterwards like any zone's.
create or replace function public.admin_create_service_area(p_name text, p_boundary jsonb, p_city_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_city uuid; v_name text := btrim(coalesce(p_name, '')); v_pin text; z public.delivery_zones; v_problem text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'NAME_INVALID: Give the area a name of 2 to 80 letters.'; end if;
  if p_boundary is null or jsonb_typeof(p_boundary) = 'null' then raise exception 'BOUNDARY_INVALID: Draw the area on the map first.'; end if;
  v_problem := public._boundary_problem(p_boundary);
  if v_problem is not null then raise exception 'BOUNDARY_INVALID: %', v_problem; end if;
  v_city := coalesce(p_city_id, (select id from public.cities where is_active order by created_at limit 1));
  if v_city is null or not exists (select 1 from public.cities where id = v_city) then raise exception 'CITY_NOT_FOUND: Switch a city on first.'; end if;
  v_pin := coalesce((select pincode from public.delivery_zones where city_id = v_city order by created_at limit 1),
                    nullif(public.get_setting('pickup_point') ->> 'pincode', ''));
  if v_pin is null or v_pin !~ '^[1-9][0-9]{5}$' then raise exception 'PINCODE_MISSING: Add the shop''s pincode in Settings first.'; end if;
  insert into public.delivery_zones (city_id, name, area, pincode, center_lat, center_lng, radius_km, boundary,
    delivery_fee, min_order_amount, free_delivery_threshold, eta_min_minutes, eta_max_minutes, express_supported, is_active)
  values (v_city, v_name, v_name, v_pin, 0, 0, 1, p_boundary,
    public.get_setting_num('delivery_fee_base', 25), public.get_setting_num('min_order_amount', 0),
    public.get_setting_num('free_delivery_threshold', 499),
    public.get_setting_num('delivery_eta_min_minutes', 30)::int,
    greatest(public.get_setting_num('delivery_eta_max_minutes', 60), public.get_setting_num('delivery_eta_min_minutes', 30))::int,
    false, true)
  returning * into z;
  perform public.audit('zone.created', 'delivery_zones', z.id::text, null,
    jsonb_build_object('name', z.name, 'boundary', z.boundary, 'area_km2', z.area_km2));
  return jsonb_build_object('id', z.id, 'name', z.name, 'area_km2', z.area_km2);
end $$;

-- Stop or start new orders in one area (p_zone_id), or in every area that is switched on (null).
-- p_minutes: come back by itself after that long; null = until someone starts it again.
create or replace function public.admin_pause_zone(p_zone_id uuid, p_paused boolean, p_reason text default null, p_minutes int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_reason text := nullif(left(btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g')), 80), ''); v_n int := 0; r public.delivery_zones;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_paused is null then raise exception 'INVALID_INPUT'; end if;
  if p_minutes is not null and (p_minutes < 5 or p_minutes > 1440) then raise exception 'INVALID_MINUTES: Choose 5 minutes to 24 hours, or leave it open.'; end if;
  if p_zone_id is not null and not exists (select 1 from public.delivery_zones where id = p_zone_id) then raise exception 'ZONE_NOT_FOUND'; end if;
  for r in select * from public.delivery_zones where (p_zone_id is not null and id = p_zone_id) or (p_zone_id is null and is_active) order by id for update loop
    if p_paused then
      update public.delivery_zones set paused_at = coalesce(case when public._zone_paused(r) then r.paused_at end, now()),
        paused_until = case when p_minutes is null then null else now() + make_interval(mins => p_minutes) end,
        paused_reason = v_reason, paused_by = auth.uid(), updated_at = now()
      where id = r.id;
      perform public.audit('zone.paused', 'delivery_zones', r.id::text,
        jsonb_build_object('paused_at', r.paused_at, 'paused_until', r.paused_until, 'paused_reason', r.paused_reason),
        jsonb_build_object('name', r.name, 'reason', v_reason, 'minutes', p_minutes, 'all', p_zone_id is null));
      v_n := v_n + 1;
    elsif r.paused_at is not null then
      update public.delivery_zones set paused_at = null, updated_at = now() where id = r.id;
      perform public.audit('zone.resumed', 'delivery_zones', r.id::text,
        jsonb_build_object('paused_at', r.paused_at, 'paused_until', r.paused_until, 'paused_reason', r.paused_reason),
        jsonb_build_object('name', r.name, 'all', p_zone_id is null));
      v_n := v_n + 1;
    end if;
  end loop;
  return jsonb_build_object('changed', v_n, 'paused', p_paused);
end $$;

-- What the staff map needs in one read: every area, the shop, and where saved addresses are (points only,
-- no names), each with the area that decides for it today.
create or replace function public.admin_service_area_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_zones jsonb; v_points jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', z.id, 'name', z.name, 'city_id', z.city_id, 'is_active', z.is_active, 'boundary', z.boundary,
    'center_lat', z.center_lat, 'center_lng', z.center_lng, 'radius_km', z.radius_km, 'area_km2', z.area_km2,
    'paused', public._zone_paused(z), 'paused_at', z.paused_at, 'paused_until', z.paused_until, 'paused_reason', z.paused_reason,
    'delivery_fee', z.delivery_fee, 'eta_min_minutes', z.eta_min_minutes, 'eta_max_minutes', z.eta_max_minutes
  ) order by z.is_active desc, z.name), '[]'::jsonb) into v_zones from public.delivery_zones z;
  select coalesce(jsonb_agg(jsonb_build_object('lat', round(a.lat::numeric, 5), 'lng', round(a.lng::numeric, 5),
    'zone_id', (public._service_zone(null, a.lat, a.lng)).id)), '[]'::jsonb) into v_points
  from (select lat, lng from public.addresses where lat is not null and lng is not null order by created_at desc limit 2000) a;
  return jsonb_build_object('zones', v_zones, 'points', v_points,
    'pickup', public.get_setting('pickup_point'),
    'max_pin_km', public.get_setting_num('delivery_max_pin_km', 25),
    'pin_required', public.get_setting_bool('geofence_pin_required', false),
    'no_pin_addresses', (select count(*) from public.addresses where lat is null or lng is null));
end $$;

-- ---------------------------------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------------------------------
revoke all on function public._boundary_problem(jsonb) from public, anon, authenticated;
revoke all on function public._boundary_area_km2(jsonb) from public, anon, authenticated;
revoke all on function public._point_in_boundary(double precision, double precision, jsonb) from public, anon, authenticated;
revoke all on function public._zone_contains(public.delivery_zones, double precision, double precision) from public, anon, authenticated;
revoke all on function public._zone_paused(public.delivery_zones) from public, anon, authenticated;
revoke all on function public._delivery_zone_derive() from public, anon, authenticated;
revoke all on function public._service_zone(text, double precision, double precision) from public, anon, authenticated;

grant execute on function public.find_zone(text, double precision, double precision) to anon, authenticated;
grant execute on function public.check_serviceability(text, double precision, double precision) to anon, authenticated;
revoke all on function public.service_status(text, double precision, double precision) from public;
grant execute on function public.service_status(text, double precision, double precision) to anon, authenticated;
revoke all on function public.service_areas() from public;
grant execute on function public.service_areas() to anon, authenticated;

revoke all on function public.admin_set_zone_boundary(uuid, jsonb) from public, anon;
revoke all on function public.admin_create_service_area(text, jsonb, uuid) from public, anon;
revoke all on function public.admin_pause_zone(uuid, boolean, text, int) from public, anon;
revoke all on function public.admin_service_area_overview() from public, anon;
grant execute on function public.admin_set_zone_boundary(uuid, jsonb) to authenticated;
grant execute on function public.admin_create_service_area(text, jsonb, uuid) to authenticated;
grant execute on function public.admin_pause_zone(uuid, boolean, text, int) to authenticated;
grant execute on function public.admin_service_area_overview() to authenticated;
