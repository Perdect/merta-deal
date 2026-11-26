-- 0065 (26 Nov 2026, launch audit): coupons.
--
-- 1. A cancelled or rejected order gives its coupon back. cancel_order / fulfil_order('reject') never touched
--    coupon_usage or coupons.used_count, so a customer whose order was cancelled (by them, by the shop, or the
--    old unpaid-UPI expiry) was told "You have already used this coupon", and limited coupons ran out early.
--    The usage row of that order is deleted and the coupon's count lowered, once (a second status change finds
--    no row). Delivered orders keep theirs.
-- 2. apply_coupon checks the minimum against the same subtotal as cart_summary: the eggless extra of a cake
--    line is part of the item price there (0049), but apply_coupon summed the bare selling price, so a cake near a
--    coupon's minimum was refused at Apply although the bill qualified.
-- Re-runnable.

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

create or replace function public.apply_coupon(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart public.carts; v_sub numeric; v_cats uuid[]; v_res jsonb; v_cart_id uuid;
begin
  v_cart_id := public.get_or_create_cart();
  select * into v_cart from public.carts where id = v_cart_id;
  -- Same subtotal as cart_summary: the selling price plus a chosen eggless extra, per unit.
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
