-- 0072: Delete for every product (owner, 7 Dec 2026: "I want delete option for every product").
-- Needs 0071 (_product_history_counts, products_delete_guard_trg) applied first.
--
-- admin_delete_product(p_product_id) is the only way the admin app deletes a product. It does one of two
-- things, and says which:
--   * mode 'deleted': nothing is on record for the product (no order line, stock record, purchase, packing
--     scan, review or price change, the same counts as 0071). The row is removed for good, with its empty
--     listing, cart lines and wishlist rows. 0071's guard still stands behind this.
--   * mode 'removed': something is on record. Those rows reference the product and must not change
--     (order lines restrict, the passbook is immutable, purchases restrict), so the row itself stays as the
--     thing they point at, and the product is removed from the catalogue PERMANENTLY:
--       - deleted_at / deleted_by are set; it is switched off and can never be switched back on
--         (products_deleted_stays_off_trg, inventory_deleted_stays_off_trg refuse with PRODUCT_DELETED);
--       - its web address and packet barcode are freed (slug gets a "-deleted-" suffix, barcode cleared), so
--         a new product can use them;
--       - available stock goes to zero through _inv_move ("Product deleted"), so the passbook records it;
--         stock reserved for an order already placed stays, so that order is still packed and delivered;
--       - it leaves carts, wishlists, wholesale case settings, buyers' monthly lists and business menus;
--         price changes still waiting to run are cancelled;
--       - it is left out of every admin list and picker (the app filters deleted_at), the inventory screen
--         (below) and, being inactive, the shop.
--     Past orders, bills, payments, stock records, purchases, packing scans, reviews, price history and the
--     audit log are not touched.
-- Pictures: the function returns the product's picture addresses that nothing else uses (no other product,
-- no order line, category, banner or brand), and clears them from the row; the app then removes those files
-- from Storage (Storage objects can only be removed through the Storage API). A picture any past bill shows
-- is kept.
-- Only admins: is_admin() inside the function, execute revoked from anon. Pure ASCII on purpose (see 0070).

alter table public.products add column if not exists deleted_at timestamptz;
alter table public.products add column if not exists deleted_by uuid references public.profiles(id) on delete set null;
create index if not exists products_not_deleted_idx on public.products (name) where deleted_at is null;

-- A deleted product stays deleted: it cannot be switched on, un-deleted, or have its listing switched on.
create or replace function public.products_deleted_stays_off()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.deleted_at is not null then
    if new.deleted_at is null or new.is_active then
      raise exception 'PRODUCT_DELETED: % was deleted and cannot be brought back', old.name;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists products_deleted_stays_off_trg on public.products;
create trigger products_deleted_stays_off_trg before update on public.products
for each row execute function public.products_deleted_stays_off();

create or replace function public.inventory_deleted_stays_off()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.is_active and not old.is_active
     and exists (select 1 from public.products where id = new.product_id and deleted_at is not null) then
    raise exception 'PRODUCT_DELETED: this product was deleted and cannot be sold again';
  end if;
  return new;
end $$;
drop trigger if exists inventory_deleted_stays_off_trg on public.inventory;
create trigger inventory_deleted_stays_off_trg before update on public.inventory
for each row execute function public.inventory_deleted_stays_off();

-- Picture addresses of one product that no other row uses.
create or replace function public._product_unshared_images(p public.products)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct u), '{}') from (
    select unnest(array_append(coalesce(p.images, '{}'), p.image_url)) as u
  ) s
  where u is not null and btrim(u) <> ''
    and not exists (select 1 from public.products o where o.id <> p.id and (o.image_url = u or u = any(o.images)))
    and not exists (select 1 from public.order_items oi where oi.image_url = u)
    and not exists (select 1 from public.categories c where c.image_url = u)
    and not exists (select 1 from public.banners b where b.image_url = u)
    and not exists (select 1 from public.brands br where br.logo_url = u);
$$;
revoke all on function public._product_unshared_images(public.products) from public, anon, authenticated;

create or replace function public.admin_delete_product(p_product_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.products;
  h jsonb;
  v_history boolean;
  v_images text[];
  v_zeroed int := 0;
  inv record;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into p from public.products where id = p_product_id for update;
  if p.id is null then raise exception 'NOT_FOUND: product'; end if;
  if p.deleted_at is not null then
    return jsonb_build_object('ok', true, 'mode', 'removed', 'already', true, 'name', p.name, 'images', '[]'::jsonb);
  end if;

  h := public._product_history_counts(p.id);
  v_history := (h->>'orders')::int + (h->>'stock')::int + (h->>'purchases')::int + (h->>'packing')::int
             + (h->>'reviews')::int + (h->>'prices')::int > 0;
  v_images := public._product_unshared_images(p);

  if not v_history then
    delete from public.products where id = p.id;   -- 0071's guard re-checks under the same lock
    return jsonb_build_object('ok', true, 'mode', 'deleted', 'name', p.name, 'history', h, 'images', to_jsonb(v_images));
  end if;

  -- Nothing more can be bought or planned with it.
  delete from public.cart_items where inventory_id in (select id from public.inventory where product_id = p.id);
  delete from public.wishlists where product_id = p.id;
  delete from public.wholesale_list_items where product_id = p.id;
  delete from public.wholesale_products where product_id = p.id;
  update public.business_menu_items set product_id = null where product_id = p.id;
  update public.scheduled_price_changes set status = 'cancelled', error = 'Product deleted'
   where product_id = p.id and status = 'scheduled';

  -- Available stock to zero, recorded. A loose product shares its gram pool with others: the pool is left alone.
  if p.stock_pool_id is null then
    for inv in select id, stock_qty from public.inventory where product_id = p.id and stock_qty > 0 loop
      perform public._inv_move(inv.id, 'adjust', -inv.stock_qty, 0, null, p.id, 'Product deleted', 'manual_adjust', 'product_delete');
      v_zeroed := v_zeroed + inv.stock_qty;
    end loop;
  end if;
  update public.inventory set is_active = false where product_id = p.id and is_active;

  update public.products
     set deleted_at = now(), deleted_by = auth.uid(), is_active = false,
         slug = left(slug, 80) || '-deleted-' || left(replace(id::text, '-', ''), 8),
         barcode = null,
         image_url = case when image_url = any(v_images) then null else image_url end,
         images = coalesce((select array_agg(u order by ord) from unnest(images) with ordinality t(u, ord) where not (u = any(v_images))), '{}')
   where id = p.id;

  return jsonb_build_object('ok', true, 'mode', 'removed', 'name', p.name, 'history', h,
    'stock_zeroed', v_zeroed, 'images', to_jsonb(v_images));
end $$;
revoke all on function public.admin_delete_product(uuid) from public, anon;
grant execute on function public.admin_delete_product(uuid) to authenticated;

-- Inventory screen: a deleted product is gone from it (its passbook stays readable in the Passbook tab).
create or replace function public.admin_inventory_overview(p_q text default null, p_category uuid default null, p_filter text default null, p_limit int default 25, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return (
    with base as (
      select i.id, i.product_id, p.name, p.slug, p.pack_label, p.image_url, b.name as brand_name, c.name as category_name, c.id as category_id,
             i.stock_qty as available, i.reserved_qty as reserved, i.stock_qty + i.reserved_qty as physical, i.low_stock_threshold, i.status::text as status, i.is_active,
             i.selling_price, i.avg_cost, i.updated_at,
             (select max(pb.created_at) from public.inventory_passbook pb where pb.inventory_id = i.id) as last_move_at,
             (select count(*) from public.orders o join public.order_items oi on oi.order_id = o.id where oi.inventory_id = i.id and o.stock_state = 'reserved') as open_orders
      from public.inventory i join public.products p on p.id = i.product_id
      left join public.brands b on b.id = p.brand_id left join public.categories c on c.id = p.category_id
      where p.deleted_at is null
        and (v_q is null or p.name ilike '%' || v_q || '%' or coalesce(p.sku, '') ilike '%' || v_q || '%' or coalesce(b.name, '') ilike '%' || v_q || '%')
        and (p_category is null or c.id = p_category or c.parent_id = p_category)
    ), filtered as (
      select * from base
      where p_filter is null or p_filter = ''
         or (p_filter = 'low' and available > 0 and available <= low_stock_threshold)
         or (p_filter = 'out' and available <= 0)
         or (p_filter = 'reserved' and reserved > 0)
         or (p_filter = 'paused' and not is_active)
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(f) order by case when f.available <= 0 then 0 when f.available <= f.low_stock_threshold then 1 else 2 end, f.name)
                        from (select * from filtered order by case when available <= 0 then 0 when available <= low_stock_threshold then 1 else 2 end, name limit p_limit offset p_offset) f), '[]'::jsonb),
      'total', (select count(*) from filtered),
      'counts', jsonb_build_object(
        'all', (select count(*) from base),
        'low', (select count(*) from base where available > 0 and available <= low_stock_threshold),
        'out', (select count(*) from base where available <= 0),
        'reserved', (select count(*) from base where reserved > 0),
        'paused', (select count(*) from base where not is_active)),
      'totals', jsonb_build_object(
        'available', (select coalesce(sum(available), 0) from base),
        'reserved', (select coalesce(sum(reserved), 0) from base),
        'physical', (select coalesce(sum(physical), 0) from base),
        'low', (select count(*) from base where available > 0 and available <= low_stock_threshold),
        'out', (select count(*) from base where available <= 0))
    ));
end $$;
revoke all on function public.admin_inventory_overview(text, uuid, text, int, int) from public, anon;
grant execute on function public.admin_inventory_overview(text, uuid, text, int, int) to authenticated;
