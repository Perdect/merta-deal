-- 0066 (26 Nov 2026): database fixes from the launch audit. Each part edits the LIVE definition in place
-- (pg_get_functiondef + a precise text change), because several production functions were applied as
-- scripts and differ from the migration files. A part whose text is not found is skipped with a NOTICE,
-- never half-applied. Re-runnable. Includes 0065 (coupons), which was written but not applied.

-- 1. "‚Çπ" instead of "₹" (and ¬∑ ‚Äî √ó ‚Üí ‚Äì): 14 functions were applied with the wrong text encoding,
--    so notifications, rider offers and pay labels showed garbled symbols. Every public function containing
--    one of these sequences is re-created with the right characters (grants and owners are kept).
do $$
declare r record; def text; n int := 0;
begin
  for r in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'public' and p.prokind = 'f' and p.prosrc ~ '(‚Çπ|¬∑|‚Äî|√ó|‚Üí|‚Äì)'
  loop
    def := pg_get_functiondef(r.oid);
    def := replace(def, '‚Çπ', '₹'); def := replace(def, '¬∑', '·'); def := replace(def, '‚Äî', '—');
    def := replace(def, '√ó', '×');  def := replace(def, '‚Üí', '→'); def := replace(def, '‚Äì', '–');
    execute def; n := n + 1;
  end loop;
  raise notice '0066: re-encoded % functions', n;
end $$;

-- The notifications already written with the garbled text (titles and bodies people still see in the app).
update public.notifications set
  title = replace(replace(replace(replace(replace(replace(title, '‚Çπ', '₹'), '¬∑', '·'), '‚Äî', '—'), '√ó', '×'), '‚Üí', '→'), '‚Äì', '–'),
  body  = replace(replace(replace(replace(replace(replace(body,  '‚Çπ', '₹'), '¬∑', '·'), '‚Äî', '—'), '√ó', '×'), '‚Üí', '→'), '‚Äì', '–')
where title ~ '(‚Çπ|¬∑|‚Äî|√ó|‚Üí|‚Äì)' or body ~ '(‚Çπ|¬∑|‚Äî|√ó|‚Üí|‚Äì)';

-- 2. A map pin far outside the delivery area: refused by cart_summary (and so by place_order, which refuses
--    a cart that is not serviceable), instead of a per-kilometre fee and rider pay for the whole distance
--    (an address pinned 100 km away charged ₹805 and paid the rider ₹520). The limit is a setting.
insert into public.settings (key, value, "group", label, description, is_public)
values ('delivery_max_pin_km', '25'::jsonb, 'delivery', 'Farthest map pin (km)', 'A delivery address whose map pin is farther than this from the pickup point is refused as a wrong pin.', false)
on conflict (key) do nothing;
do $$
declare def text; old text := 'v_dist := public.haversine_km(v_addr.lat, v_addr.lng, (v_pp ->> ''lat'')::double precision, (v_pp ->> ''lng'')::double precision);';
begin
  def := pg_get_functiondef('public.cart_summary'::regproc);
  if position('delivery_max_pin_km' in def) > 0 then raise notice '0066: cart_summary already has the pin limit'; return; end if;
  if position(old in def) = 0 then raise notice '0066: cart_summary distance line not found, skipped'; return; end if;
  def := replace(def, old, old || E'\n    if v_dist > public.get_setting_num(''delivery_max_pin_km'', 25) then\n      v_serviceable := false; v_msg := ''The map pin on this address is far from the shop. Add the exact location again.'';\n    end if;');
  execute def;
end $$;

-- 3. Privacy: a rider who has only been OFFERED an order could read the customer's name, phone and address
--    through order_tracking (it picked the latest assignment including offers). Offers now count only for
--    admins (the order panel shows "Offer sent"); for everyone else only accepted / picked up / delivered.
do $$
declare def text; old text := 'a1.status in (''offered'',''accepted'',''picked_up'',''delivered'')';
begin
  def := pg_get_functiondef('public.order_tracking'::regproc);
  if position(old in def) = 0 then raise notice '0066: order_tracking assignment filter not found, skipped'; return; end if;
  def := replace(def, old, '(a1.status in (''accepted'',''picked_up'',''delivered'') or (a1.status = ''offered'' and public.is_admin()))');
  execute def;
end $$;

-- 4. Privacy: a customer could read the rider's whole record (live location, licence, Aadhaar last 4,
--    emergency contact) for ever after a delivery. Now only while that rider has their order in hand;
--    order_tracking still gives them the name and vehicle.
create or replace function public.can_view_rider(p_rider_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.delivery_partners dp where dp.id = p_rider_id and dp.user_id = auth.uid())
      or public.is_admin()
      or exists (
        select 1 from public.delivery_assignments a join public.orders o on o.id = a.order_id
        where a.rider_id = p_rider_id and a.status in ('accepted','picked_up') and o.user_id = auth.uid());
$$;

-- 5. Coupons (was 0065): a cancelled or rejected order gives its coupon back, once.
create or replace function public._release_coupon_on_cancel()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('cancelled', 'rejected') and old.status is distinct from new.status and old.status not in ('cancelled', 'rejected') then
    with gone as (
      delete from public.coupon_usage where order_id = new.id returning coupon_id
    ), per as (
      select coupon_id, count(*)::int as n from gone group by coupon_id
    )
    update public.coupons c set used_count = greatest(0, c.used_count - per.n)
    from per where c.id = per.coupon_id;
  end if;
  return new;
end $$;
revoke all on function public._release_coupon_on_cancel() from public, anon, authenticated;
drop trigger if exists orders_release_coupon_on_cancel_trg on public.orders;
create trigger orders_release_coupon_on_cancel_trg after update of status on public.orders
  for each row execute function public._release_coupon_on_cancel();

-- 6. apply_coupon checks the minimum against the same subtotal as the bill (eggless extra included).
create or replace function public.apply_coupon(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart public.carts; v_sub numeric; v_cats uuid[]; v_res jsonb; v_cart_id uuid;
begin
  v_cart_id := public.get_or_create_cart();
  select * into v_cart from public.carts where id = v_cart_id;
  select coalesce(sum(ci.quantity * (i.selling_price + case when ci.eggless then coalesce(p.eggless_extra, 0) else 0::numeric end)), 0),
         array_agg(distinct p.category_id)
    into v_sub, v_cats
  from public.cart_items ci join public.inventory i on i.id = ci.inventory_id join public.products p on p.id = ci.product_id
  where ci.cart_id = v_cart.id;
  v_res := public.validate_coupon(p_code, v_sub, v_cats);
  if (v_res ->> 'valid')::boolean then
    update public.carts set coupon_id = (v_res ->> 'coupon_id')::uuid where id = v_cart.id;
  end if;
  return v_res;
end $$;
