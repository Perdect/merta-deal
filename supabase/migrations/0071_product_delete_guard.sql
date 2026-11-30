-- 0071: Product deletion is decided by the database, not only by the admin screen (30 Nov 2026).
--
-- A product can be deleted only when nothing has been recorded against it. Until now the screen checked
-- that, and the database stood behind it only partly: order lines and purchase lines refuse (ON DELETE
-- RESTRICT) and passbook rows refuse (immutable trigger), but a direct DELETE by an admin through the API
-- silently took the product's REVIEWS and PRICE HISTORY with it (ON DELETE CASCADE) and its legacy stock
-- movements with its listing. This trigger refuses the delete first, naming what is on record, so nothing
-- is ever cascaded away. Archive (is_active = false) stays the way to retire such a product.
--
-- Records that keep a product: order lines, stock records (passbook or legacy movements), purchase order /
-- goods receipt lines, packing scans, reviews, price changes, scheduled price changes. Carts, wishlists,
-- wholesale case settings and a buyer's saved list are not history and still go with the product.
-- Who may delete is unchanged: RLS (products_admin) lets only admins delete through the API.
-- Pure ASCII on purpose (see 0070).

create or replace function public._product_history_counts(p_product_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'orders',    (select count(*) from public.order_items where product_id = p_product_id),
    'stock',     greatest(
                   (select count(*) from public.inventory_passbook where product_id = p_product_id),
                   (select count(*) from public.inventory_passbook pb join public.inventory i on i.id = pb.inventory_id where i.product_id = p_product_id),
                   (select count(*) from public.inventory_movements m join public.inventory i on i.id = m.inventory_id where i.product_id = p_product_id)),
    'purchases', (select count(*) from public.purchase_order_lines where product_id = p_product_id)
               + (select count(*) from public.goods_receipt_lines where product_id = p_product_id),
    'packing',   (select count(*) from public.order_pack_events where product_id = p_product_id),
    'reviews',   (select count(*) from public.reviews where product_id = p_product_id),
    'prices',    (select count(*) from public.price_history where product_id = p_product_id)
               + (select count(*) from public.scheduled_price_changes where product_id = p_product_id));
$$;
revoke all on function public._product_history_counts(uuid) from public, anon, authenticated;

/** What is on record for a product, for the admin screen (same counts the delete guard uses). */
create or replace function public.admin_product_history(p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return public._product_history_counts(p_product_id);
end $$;
revoke all on function public.admin_product_history(uuid) from public, anon;
grant execute on function public.admin_product_history(uuid) to authenticated;

create or replace function public.products_delete_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare h jsonb; v_parts text[] := '{}';
begin
  -- Through the API only admins reach this (RLS); say so plainly if anyone else ever does.
  if coalesce(current_setting('request.jwt.claim.role', true), '') = 'authenticated' and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  h := public._product_history_counts(old.id);
  if (h->>'orders')::int    > 0 then v_parts := v_parts || ((h->>'orders') || ' order line(s)'); end if;
  if (h->>'stock')::int     > 0 then v_parts := v_parts || ((h->>'stock') || ' stock record(s)'); end if;
  if (h->>'purchases')::int > 0 then v_parts := v_parts || ((h->>'purchases') || ' purchase record(s)'); end if;
  if (h->>'packing')::int   > 0 then v_parts := v_parts || ((h->>'packing') || ' packing scan(s)'); end if;
  if (h->>'reviews')::int   > 0 then v_parts := v_parts || ((h->>'reviews') || ' review(s)'); end if;
  if (h->>'prices')::int    > 0 then v_parts := v_parts || ((h->>'prices') || ' price change(s)'); end if;
  if array_length(v_parts, 1) > 0 then
    raise exception 'PRODUCT_HAS_HISTORY: % has %, so it can be archived but not deleted', old.name, array_to_string(v_parts, ', ');
  end if;
  return old;
end $$;
drop trigger if exists products_delete_guard_trg on public.products;
create trigger products_delete_guard_trg before delete on public.products
for each row execute function public.products_delete_guard();

-- A listing with stock records cannot be deleted on its own either (its legacy movements would cascade;
-- its passbook rows already refuse). Deleting a product with no history still removes its empty listing.
create or replace function public.inventory_delete_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.inventory_passbook where inventory_id = old.id)
     or exists (select 1 from public.inventory_movements where inventory_id = old.id) then
    raise exception 'PRODUCT_HAS_HISTORY: this listing has stock records, so it can be switched off but not deleted';
  end if;
  return old;
end $$;
drop trigger if exists inventory_delete_guard_trg on public.inventory;
create trigger inventory_delete_guard_trg before delete on public.inventory
for each row execute function public.inventory_delete_guard();
