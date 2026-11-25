-- 0064: an archived product cannot be bought.
--
-- Admin → Products archives a product that has history (orders, stock records, purchases) instead of
-- deleting it: the product is switched off (products.is_active = false). The shop's product view and
-- RLS already hide a switched-off product, but the purchase path only looked at the price listing
-- (inventory.is_active): add_to_cart accepted an archived product's listing, and place_order took a cart
-- line added before the product was archived.
--
-- Two guards close that, without touching the large cart and order functions:
--   cart_items   a line for a switched-off product cannot be added, and its quantity cannot be raised
--                (lowering or removing it always works, so a customer can clear it from the cart);
--   order_items  a line for a switched-off product cannot be created, so place_order (and any other path
--                that writes order lines, wholesale placement included) fails as a whole with
--                ITEM_UNAVAILABLE: nothing is reserved, charged or left half-written.
-- Existing order lines are never touched: archiving keeps every order, bill and stock record as it was.
-- Re-runnable.

create or replace function public._refuse_archived_product()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_active boolean; v_name text;
begin
  select p.is_active, p.name into v_active, v_name from public.products p where p.id = new.product_id;
  if v_active is false then
    raise exception 'ITEM_UNAVAILABLE: % is no longer sold', v_name;
  end if;
  return new;
end $$;
revoke all on function public._refuse_archived_product() from public, anon, authenticated;

drop trigger if exists cart_items_archived_product_ins_trg on public.cart_items;
create trigger cart_items_archived_product_ins_trg before insert on public.cart_items
  for each row execute function public._refuse_archived_product();

drop trigger if exists cart_items_archived_product_up_trg on public.cart_items;
create trigger cart_items_archived_product_up_trg before update of quantity on public.cart_items
  for each row when (new.quantity > old.quantity) execute function public._refuse_archived_product();

drop trigger if exists order_items_archived_product_trg on public.order_items;
create trigger order_items_archived_product_trg before insert on public.order_items
  for each row execute function public._refuse_archived_product();
