-- 0071: Delete products (owner, 30 Nov 2026: "I want delete option", not only Archive).
--
-- Opening stock was entered for nearly every product, so the 25 Nov rule ("any history = archive only") left
-- 181 of 185 products undeletable. Now every product can be deleted:
--   * nothing on record (no order line, stock record, purchase, packing scan or review): the row is removed;
--   * something on record: the product is REMOVED from the shop and from every admin list (deleted_at set,
--     switched off, its web address freed with a "-deleted-" suffix, available stock taken to zero through
--     _inv_move with the note "Product deleted"), while past bills, stock records and price history keep it,
--     because those rows are immutable and reference it. Reserved stock for an order already placed stays,
--     so that order is still packed and delivered.
-- Pure ASCII on purpose (see 0070).

alter table public.products add column if not exists deleted_at timestamptz;
create index if not exists products_not_deleted_idx on public.products (name) where deleted_at is null;

create or replace function public.admin_delete_product(p_product_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.products;
  v_history bool;
  inv record;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into p from public.products where id = p_product_id for update;
  if p.id is null then raise exception 'NOT_FOUND: product'; end if;
  if p.deleted_at is not null then return jsonb_build_object('ok', true, 'mode', 'removed', 'already', true, 'name', p.name); end if;

  v_history := exists (select 1 from public.order_items where product_id = p.id)
    or exists (select 1 from public.inventory_passbook where product_id = p.id)
    or exists (select 1 from public.inventory_passbook pb join public.inventory i on i.id = pb.inventory_id where i.product_id = p.id)
    or exists (select 1 from public.inventory_movements m join public.inventory i on i.id = m.inventory_id where i.product_id = p.id)
    or exists (select 1 from public.purchase_order_lines where product_id = p.id)
    or exists (select 1 from public.goods_receipt_lines where product_id = p.id)
    or exists (select 1 from public.order_pack_events where product_id = p.id)
    or exists (select 1 from public.reviews where product_id = p.id);

  if not v_history then
    delete from public.products where id = p.id;
    return jsonb_build_object('ok', true, 'mode', 'deleted', 'name', p.name);
  end if;

  -- Nothing more can be bought: out of carts and wishlists, listings off.
  delete from public.cart_items where inventory_id in (select id from public.inventory where product_id = p.id);
  delete from public.wishlists where product_id = p.id;
  -- Available stock to zero, recorded (a loose product shares its pool with others: its pool is left alone).
  if p.stock_pool_id is null then
    for inv in select id, stock_qty from public.inventory where product_id = p.id and stock_qty > 0 loop
      perform public._inv_move(inv.id, 'adjust', -inv.stock_qty, 0, null, p.id, 'Product deleted', 'manual_adjust', 'product_delete');
    end loop;
  end if;
  update public.inventory set is_active = false where product_id = p.id;
  update public.products
     set deleted_at = now(), is_active = false,
         slug = left(slug, 80) || '-deleted-' || left(replace(id::text, '-', ''), 6)
   where id = p.id;
  return jsonb_build_object('ok', true, 'mode', 'removed', 'name', p.name);
end $$;
revoke all on function public.admin_delete_product(uuid) from public, anon;
grant execute on function public.admin_delete_product(uuid) to authenticated;

-- Inventory screen: deleted products are gone from it (their passbook stays readable in the Passbook tab).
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
