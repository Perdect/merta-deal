// Inventory reservations and passbook (0048): reserve on place, finalise on delivery, release on cancel / reject / short item; idempotent retries; insufficient stock; append-only passbook. Run from the project folder:
// required") → "order now" or a monthly restock list → proposal → the buyer approves → an admin places it
// as a real order that the normal packing/rider/OTP flow delivers. Nothing is placed without the buyer's
// approval; unpriced items can never be approved; an admin can pause a buyer. Run from the project folder:
//   node scripts/test-wholesale.mjs "$PWD"
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import fs from "node:fs";

const root = process.argv[2];
const db = await PGlite.create({ extensions: { pg_trgm } });
const read = (p) => fs.readFileSync(`${root}/${p}`, "utf8");
async function exec(label, sql) { try { await db.exec(sql); } catch (e) { console.error(`SETUP FAIL ${label}: ${e.message}`); process.exit(1); } }
await exec("shim", read("supabase/local/00_supabase_shim.sql"));
await exec("stubs", `
  create or replace function extensions.unaccent(text) returns text language sql immutable as $$ select $1 $$;
  create or replace function extensions.crypt(text, text) returns text language sql as $$ select md5($1) $$;
  create or replace function extensions.gen_salt(text) returns text language sql as $$ select 'salt' $$;
  create or replace function extensions.gen_random_bytes(int) returns bytea language sql as $$ select substring(decode(repeat(md5(random()::text), 8), 'hex') from 1 for $1) $$;`);
await exec("auth", read("supabase/local/00b_auth_tables_fallback.sql"));
const migrations = fs.readdirSync(`${root}/supabase/migrations`).filter((f) => f.endsWith(".sql")).sort();
for (const f of migrations) await exec(f, read(`supabase/migrations/${f}`).replace(/create extension if not exists "(pgcrypto|unaccent)"[^;]*;/g, ""));
await exec("seed", read("supabase/seed.sql"));
console.log(`loaded ${migrations.length} migrations + seed`);

let pass = 0, fail = 0;
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const ok = (name, cond, detail = "") => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name} ${detail}`); } };
const as = async (uid, role) => { await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]); await db.query(`select set_config('request.jwt.claim.role', $1, false)`, [role ?? (uid ? "authenticated" : "anon")]); };
// 0059: no delivery code is stored in plain text. The customer opens one on their own order screen, as the app does; the caller's identity is put back afterwards.
const doorCode = async (o) => { const me = (await db.query(`select current_setting('request.jwt.claim.sub', true) s`)).rows[0].s; await db.query(`select set_config('request.jwt.claim.sub', (select user_id::text from orders where id = $1), false)`, [o]); try { return (await db.query(`select public.customer_delivery_code($1::uuid, true) ->> 'code' as c`, [o])).rows[0].c; } finally { await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [me ?? ""]); } };
const err = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
const fnv = async (sql, params) => (await one(`select ${sql} as r`, params)).r;
const ADMIN = "10000000-0000-4000-8000-000000000001", CUST = "30000000-0000-4000-8000-000000000002", RIDER1 = "40000000-0000-4000-8000-000000000001";

await q(`update settings set value = '{"open":"06:00","close":"24:00"}'::jsonb where key = 'business_hours'`);
await q(`update settings set value = 'true'::jsonb where key in ('business_open', 'auto_accept_orders', 'cod_enabled')`);
await q(`update delivery_partners set is_online = false, current_lat = null, current_lng = null`);
await q(`update delivery_assignments set status = 'cancelled' where status in ('offered','accepted','picked_up')`);
// Seed orders were inserted directly (no place_order), so they carry no stock_state; close them so dispatch only sees ours.
await q(`update orders set status = 'cancelled' where status not in ('delivered','completed','cancelled','rejected')`);
const addr = (await one(`select id from addresses where user_id = $1 order by is_default desc limit 1`, [CUST])).id;
const invs = await q(`select i.id, i.product_id, i.stock_qty, i.reserved_qty, i.selling_price from inventory i join products p on p.id = i.product_id where i.stock_qty > 60 and i.selling_price between 100 and 400 and p.stock_pool_id is null and i.is_active and p.is_active order by i.selling_price desc, i.id limit 2`);
const A = invs[0].id, B = invs[1].id;
const bal = async (inv) => one(`select stock_qty as available, reserved_qty as reserved, stock_qty + reserved_qty as physical from inventory where id = $1`, [inv]);
const pb = async (inv, kind) => q(`select * from inventory_passbook where inventory_id = $1 and ($2::text is null or kind = $2) order by id`, [inv, kind ?? null]);
const orderOf = async (id) => one(`select status, stock_state from orders where id = $1`, [id]);
async function placeOrder(lines, pay = "cod") {
  await as(CUST); await q(`select public.clear_cart()`);
  for (const [inv, n] of lines) await q(`select public.add_to_cart($1::uuid, $2)`, [inv, n]);
  return (await fnv(`public.place_order($1::uuid, $2::public.payment_method, 'standard', null)`, [addr, pay])).order_id;
}
async function deliver(o) {
  await as(ADMIN); await q(`select public.fulfil_order($1::uuid, 'ready')`, [o]);
  await as(RIDER1); await q(`select public.rider_set_online(true, 26.6480, 74.0325)`);
  const off = (await fnv(`public.rider_assignments(array['offered'])`)).find((x) => x.order.id === o);
  await q(`select public.rider_respond_assignment($1::uuid, true)`, [off.id]); await q(`select public.rider_pickup($1::uuid)`, [off.id]);
  const otp = await doorCode(o);
  await q(`select public.verify_delivery_otp($1::uuid, $2, true, false)`, [off.id, otp]);
  return off.id;
}

console.log("Migration state");
ok("orders inserted outside place_order (seed) carry no stock state and are left alone", (await one(`select count(*)::int n from orders where stock_state is null`)).n === (await one(`select count(*)::int n from orders`)).n);
ok("reserved stock equals the open orders' lines", (await one(`select coalesce(sum(i.reserved_qty), 0)::int r, coalesce((select sum(oi.quantity) from order_items oi join orders o on o.id = oi.order_id where o.stock_state = 'reserved' and oi.inventory_id is not null), 0)::int l from inventory i`)).r === (await one(`select coalesce((select sum(oi.quantity) from order_items oi join orders o on o.id = oi.order_id where o.stock_state = 'reserved' and oi.inventory_id is not null), 0)::int l`)).l);
ok("the passbook is RLS-protected and admin-only", (await one(`select relrowsecurity rs from pg_class where relname = 'inventory_passbook'`)).rs === true && /is_admin/.test((await one(`select qual from pg_policies where tablename = 'inventory_passbook'`)).qual));

console.log("Reserve → deliver");
const a0 = await bal(A), b0 = await bal(B);
const o1 = await placeOrder([[A, 3], [B, 2]]);
let a1 = await bal(A), b1 = await bal(B);
ok("placing moves stock from available to reserved, physical unchanged", a1.available === a0.available - 3 && a1.reserved === a0.reserved + 3 && a1.physical === a0.physical && b1.available === b0.available - 2 && b1.reserved === b0.reserved + 2, JSON.stringify([a0, a1]));
ok("the order is marked reserved", (await orderOf(o1)).stock_state === "reserved");
let rows = await pb(A, "reserve");
const last = rows[rows.length - 1];
ok("the passbook row records the order, the deltas and both balances", last.order_id === o1 && last.delta_available === -3 && last.delta_reserved === 3 && last.available_before === a0.available && last.available_after === a1.available && last.reserved_before === a0.reserved && last.reserved_after === a1.reserved && last.physical_before === last.physical_after, JSON.stringify(last));
ok("the legacy movement row is still written for older screens", (await one(`select count(*)::int n from inventory_movements where inventory_id = $1 and reference_id = $2 and reason = 'order' and delta = -3`, [A, o1])).n === 1);
ok("exactly one passbook row per line, not two", (await one(`select count(*)::int n from inventory_passbook where order_id = $1`, [o1])).n === 2);
await deliver(o1);
const a2 = await bal(A);
ok("delivery removes the reserved quantity from physical stock, available untouched", a2.available === a1.available && a2.reserved === a1.reserved - 3 && a2.physical === a1.physical - 3, JSON.stringify([a1, a2]));
ok("the order is finalised", (await orderOf(o1)).status === "delivered" && (await orderOf(o1)).stock_state === "finalised");
ok("a 'deliver' passbook row links the order", (await pb(A, "deliver")).some((r) => r.order_id === o1 && r.delta_reserved === -3 && r.delta_available === 0));
ok("finalising again is a no-op (retry safe)", (await fnv(`public._order_finalise_stock($1::uuid)`, [o1])) === 0 && (await bal(A)).reserved === a2.reserved);
ok("releasing a delivered order changes nothing", (await fnv(`public._order_release_stock($1::uuid)`, [o1])) === 0 && (await bal(A)).available === a2.available);

console.log("Reserve → cancel");
const o2 = await placeOrder([[A, 4]]);
const a3 = await bal(A);
ok("reserved again", a3.reserved === a2.reserved + 4 && a3.available === a2.available - 4);
await as(CUST);
await q(`select public.cancel_order($1::uuid, 'Changed my mind')`, [o2]);
const a4 = await bal(A);
ok("cancelling returns the quantity to available and clears the reservation", a4.available === a2.available && a4.reserved === a2.reserved && a4.physical === a3.physical, JSON.stringify([a3, a4]));
ok("the order is marked released", (await orderOf(o2)).stock_state === "released");
ok("a 'release' passbook row is written with the reason", (await pb(A, "release")).some((r) => r.order_id === o2 && r.delta_available === 4 && r.delta_reserved === -4 && /Changed my mind/.test(r.note)));
ok("a second cancel is refused and moves nothing", /CANNOT_CANCEL/.test((await err(`select public.cancel_order($1::uuid)`, [o2])) ?? "") && (await bal(A)).available === a4.available);
ok("the internal release is idempotent too", (await fnv(`public._order_release_stock($1::uuid)`, [o2])) === 0 && (await bal(A)).reserved === a4.reserved);

console.log("Reject and item short");
const o3 = await placeOrder([[A, 2], [B, 5]]);
await as(ADMIN);
await q(`select public.fulfil_order($1::uuid, 'reject', 'Out of delivery area')`, [o3]);
ok("rejecting releases every line", (await bal(A)).available === a4.available && (await bal(B)).reserved === b0.reserved && (await orderOf(o3)).stock_state === "released");
const o4 = await placeOrder([[B, 5]]);
const b4 = await bal(B);
const item = await one(`select id from order_items where order_id = $1 and inventory_id = $2`, [o4, B]);
await as(ADMIN);
const x = await fnv(`public.admin_raise_item_exception($1::uuid, 3, 'Only 3 on the shelf')`, [item.id]);
await as(CUST); await q(`select public.customer_resolve_exception($1::uuid, true)`, [x.id]);
const b5 = await bal(B);
ok("an approved short item releases only the missing quantity", b5.available === b4.available + 2 && b5.reserved === b4.reserved - 2, JSON.stringify([b4, b5]));
ok("the exception release is in the passbook with the exception as reference", (await pb(B, "exception_release")).some((r) => r.order_id === o4 && r.delta_available === 2 && r.delta_reserved === -2 && r.reference_id === x.id));
ok("the order still holds the reduced reservation", (await orderOf(o4)).stock_state === "reserved" && (await one(`select quantity from order_items where id = $1`, [item.id])).quantity === 3);
await deliver(o4);
ok("delivering the reduced order takes 3 out of physical stock", (await bal(B)).physical === b5.physical - 3 && (await bal(B)).reserved === b5.reserved - 3);

console.log("Insufficient stock and concurrency");
await as(ADMIN);
const scarce = await one(`select i.id from inventory i join products p on p.id = i.product_id where i.is_active and p.is_active and p.stock_pool_id is null and i.id not in ($1, $2) and i.stock_qty >= 5 and i.selling_price >= 100 and i.max_order_qty >= 3 order by i.stock_qty, i.id limit 1`, [A, B]);
await q(`select public.adjust_stock($1::uuid, $2, 'correction', 'Set to 5 for the test')`, [scarce.id, 5 - (await bal(scarce.id)).available]);
ok("adjusting to a known figure is recorded as a correction", (await bal(scarce.id)).available === 5 && (await pb(scarce.id, "correction")).length >= 1);
const o5 = await placeOrder([[scarce.id, 3]]);
ok("the first customer reserves 3 of 5", (await bal(scarce.id)).available === 2 && (await bal(scarce.id)).reserved >= 3);
const e = await err(`select public.add_to_cart($1::uuid, 3)`, [scarce.id]);
const ins = e ?? (await err(`select public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr]));
ok("a second order for 3 is refused: only 2 are available", /INSUFFICIENT_STOCK|ITEMS_UNAVAILABLE|ONLY_AVAILABLE|MAX_QTY|stock/i.test(ins ?? ""), ins);
ok("the refusal moved nothing", (await bal(scarce.id)).available === 2);
await as(ADMIN);
ok("stock can never go negative by a manual change either", /NEGATIVE_STOCK/.test((await err(`select public.adjust_stock($1::uuid, -10, 'damage')`, [scarce.id])) ?? ""));
await as(CUST); await q(`select public.cancel_order($1::uuid)`, [o5]);
ok("cancelling the scarce order restores 5", (await bal(scarce.id)).available === 5);

console.log("Passbook is append-only");
await as(ADMIN);
const anyRow = (await q(`select id from inventory_passbook order by id desc limit 1`))[0];
ok("passbook rows cannot be updated", /PASSBOOK_IMMUTABLE/.test((await err(`update inventory_passbook set note = 'x' where id = $1`, [anyRow.id])) ?? ""));
ok("passbook rows cannot be deleted", /PASSBOOK_IMMUTABLE/.test((await err(`delete from inventory_passbook where id = $1`, [anyRow.id])) ?? ""));
ok("a manual adjustment writes a passbook row with actor and note", (await one(`select count(*)::int n from inventory_passbook where inventory_id = $1 and kind = 'correction' and actor_id = $2 and note = 'Set to 5 for the test'`, [scarce.id, ADMIN])).n === 1);
const ov = await fnv(`public.admin_inventory_overview(null, null, null, 500, 0)`);
const rowA = ov.rows.find((r) => r.id === A);
ok("the admin overview reports available, reserved and physical per listing", rowA && rowA.available === (await bal(A)).available && rowA.reserved === (await bal(A)).reserved && rowA.physical === rowA.available + rowA.reserved && typeof ov.totals.physical === "number");
const book = await fnv(`public.admin_inventory_passbook($1::uuid, null, null, 50, 0)`, [A]);
ok("the passbook read returns the listing's movements newest first with order numbers", book.total >= 4 && book.rows[0].id > book.rows[1].id && book.rows.some((r) => r.order_number));
await as(CUST);
ok("customers cannot read the passbook or the overview", /FORBIDDEN/.test((await err(`select public.admin_inventory_passbook()`)) ?? "") && /FORBIDDEN/.test((await err(`select public.admin_inventory_overview()`)) ?? ""));
ok("stock never went negative anywhere", (await one(`select count(*)::int n from inventory where stock_qty < 0 or reserved_qty < 0`)).n === 0);
ok("every passbook row balances: before + delta = after", (await one(`select count(*)::int n from inventory_passbook where available_before + delta_available <> available_after or reserved_before + delta_reserved <> reserved_after`)).n === 0);

console.log("Deleting or archiving a product");
await as(ADMIN);
const cat = (await one(`select category_id from products where id = (select product_id from inventory where id = $1)`, [A])).category_id;
const mk = async (name) => {
  const id = (await one(`insert into products (name, category_id, weight_value, weight_unit, mrp, is_active) values ($1, $2, 1, 'pcs', 50, true) returning id`, [name, cat])).id;
  const inv = (await one(`insert into inventory (product_id, selling_price, mrp, stock_qty, is_active) values ($1, 50, 50, 0, true) returning id`, [id])).id;
  return { id, inv };
};
const fresh = await mk("Never Stocked Test Item");
const freshErr = await err(`delete from products where id = $1`, [fresh.id]);
ok("a product with no orders and no stock history deletes, listing and all", freshErr === null && (await one(`select count(*)::int n from products where id = $1`, [fresh.id])).n === 0 && (await one(`select count(*)::int n from inventory where id = $1`, [fresh.inv])).n === 0, freshErr ?? "");
const stocked = await mk("Stocked Test Item");
await q(`select public.adjust_stock($1::uuid, 50, 'restock', 'Opening stock')`, [stocked.inv]);
const stockedErr = await err(`delete from products where id = $1`, [stocked.id]);
ok("a product with stock history is refused by the database itself, and nothing is half-deleted", /PRODUCT_HAS_HISTORY|PASSBOOK_IMMUTABLE/.test(stockedErr ?? "")
  && (await one(`select count(*)::int n from products where id = $1`, [stocked.id])).n === 1 && (await one(`select count(*)::int n from inventory where id = $1`, [stocked.inv])).n === 1 && (await pb(stocked.inv)).length === 1, stockedErr ?? "");
const soldProduct = (await one(`select product_id from inventory where id = $1`, [A])).product_id;
const soldErr = await err(`delete from products where id = $1`, [soldProduct]);
ok("a product with past orders is refused too, and keeps its order lines and passbook", /PRODUCT_HAS_HISTORY|foreign key|violates|PASSBOOK_IMMUTABLE/i.test(soldErr ?? "") && (await one(`select count(*)::int n from order_items where product_id = $1`, [soldProduct])).n > 0 && (await pb(A)).length >= 4, soldErr ?? "");

// Archive = switch the product off. A customer has it in the cart before it is archived.
// Three of them clear the minimum order, so checkout reaches the line itself.
await as(ADMIN); await q(`update inventory set max_order_qty = 10 where id = $1`, [stocked.inv]);
await as(CUST); await q(`select public.clear_cart()`); await q(`select public.add_to_cart($1::uuid, 4)`, [stocked.inv]);
await as(ADMIN);
const pbBefore = (await pb(stocked.inv)).length;
await q(`update products set is_active = false where id = $1`, [stocked.id]);
ok("an archived product is gone from the shop's product view", (await one(`select count(*)::int n from v_product_cards where id = $1`, [stocked.id])).n === 0);
await as(CUST);
ok("it cannot be added to a cart", /UNAVAILABLE|not available|NOT_FOUND|inactive/i.test((await err(`select public.add_to_cart($1::uuid, 1)`, [stocked.inv])) ?? ""));
const orderErr = await err(`select public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr]);
ok("an order with it already in the cart is refused at checkout, and nothing is reserved", /ITEM_UNAVAILABLE|ITEMS_UNAVAILABLE/i.test(orderErr ?? "") && (await bal(stocked.inv)).reserved === 0 && (await bal(stocked.inv)).available === 50, orderErr ?? "");
ok("the customer can still take it out of the cart", (await err(`select public.add_to_cart($1::uuid, 0)`, [stocked.inv])) === null);
await q(`select public.clear_cart()`);
await as(ADMIN);
ok("archiving kept its stock history and listing", (await pb(stocked.inv)).length === pbBefore && (await one(`select count(*)::int n from inventory where id = $1`, [stocked.inv])).n === 1);
const histProduct = (await one(`select product_id from inventory where id = $1`, [A])).product_id;
await q(`update products set is_active = false where id = $1`, [histProduct]);
ok("an archived product that was sold keeps every order line", (await one(`select count(*)::int n from order_items where product_id = $1`, [histProduct])).n > 0);
await q(`update products set is_active = true where id = $1`, [histProduct]);

// Only admins: through the API role a customer can neither delete nor archive.
await as(CUST); await db.exec(`set role authenticated`);
const custDel = await err(`delete from products where id = $1`, [stocked.id]);
const custArch = await err(`update products set is_active = true where id = $1`, [stocked.id]);
await db.exec(`reset role`);
ok("a customer cannot delete or un-archive a product", (await one(`select is_active from products where id = $1`, [stocked.id])).is_active === false && (await one(`select count(*)::int n from products where id = $1`, [stocked.id])).n === 1, `${custDel ?? ""} ${custArch ?? ""}`);
const someRow = (await q(`select id from inventory_passbook order by id desc limit 1`))[0];
ok("the passbook still refuses any change, update and delete", /PASSBOOK_IMMUTABLE/.test((await err(`update inventory_passbook set product_id = null where id = $1`, [someRow.id])) ?? "") && /PASSBOOK_IMMUTABLE/.test((await err(`delete from inventory_passbook where id = $1`, [someRow.id])) ?? ""));

console.log("The database decides what can be deleted (0071)");
await as(ADMIN);
ok("the refusal names what is on record", /PRODUCT_HAS_HISTORY: .*stock record/.test(stockedErr ?? ""), stockedErr ?? "");
const reviewed = await mk("Reviewed Only Item");
await q(`insert into reviews (user_id, target, product_id, rating) values ($1, 'product', $2, 4)`, [CUST, reviewed.id]);
const revErr = await err(`delete from products where id = $1`, [reviewed.id]);
ok("a product with only a review is refused, and the review is kept (it used to cascade away)", /PRODUCT_HAS_HISTORY: .*review/.test(revErr ?? "") && (await one(`select count(*)::int n from reviews where product_id = $1`, [reviewed.id])).n === 1, revErr ?? "");
const repriced = await mk("Repriced Only Item");
await q(`update inventory set selling_price = 45 where id = $1`, [repriced.inv]);
const priceErr = await err(`delete from products where id = $1`, [repriced.id]);
ok("a product with only a price change is refused, and its price history is kept", /PRODUCT_HAS_HISTORY: .*price change/.test(priceErr ?? "") && (await one(`select count(*)::int n from price_history where product_id = $1`, [repriced.id])).n >= 1, priceErr ?? "");
const listErr = await err(`delete from inventory where id = $1`, [stocked.inv]);
ok("a listing with stock records cannot be deleted on its own either", /PRODUCT_HAS_HISTORY/.test(listErr ?? "") && (await pb(stocked.inv)).length >= 1, listErr ?? "");
const counts = (await one(`select public.admin_product_history($1::uuid) h`, [stocked.id])).h;
ok("admin_product_history gives the admin screen the same counts", Number(counts.stock) >= 1 && Number(counts.orders) === 0);
const fresh3 = await mk("Brand New Delete Item");
const fresh3Err = await err(`delete from products where id = $1`, [fresh3.id]);
ok("a product with nothing on record still deletes, listing and all", fresh3Err === null && (await one(`select count(*)::int n from inventory where id = $1`, [fresh3.inv])).n === 0, fresh3Err ?? "");
const keep = await mk("Customer Delete Attempt");
await as(CUST);
ok("a customer cannot read the history counts", /FORBIDDEN/.test((await err(`select public.admin_product_history($1::uuid)`, [keep.id])) ?? ""));
await db.exec(`set role authenticated`);
await err(`delete from products where id = $1`, [keep.id]);
await db.exec(`reset role`);
ok("a customer's direct delete removes nothing", (await one(`select count(*)::int n from products where id = $1`, [keep.id])).n === 1);
await as(ADMIN);

console.log("Delete for every product (0072)");
await as(ADMIN);
const gone = await mk("Delete Me Clean");
await q(`update products set image_url = 'https://x.supabase.co/storage/v1/object/public/product-images/catalog/gone/a.webp', images = array['https://x.supabase.co/storage/v1/object/public/product-images/catalog/gone/a.webp'] where id = $1`, [gone.id]);
const g1 = (await one(`select public.admin_delete_product($1::uuid) r`, [gone.id])).r;
ok("nothing on record: the product is deleted for good, listing and all", g1.mode === "deleted" && (await one(`select count(*)::int n from products where id = $1`, [gone.id])).n === 0 && (await one(`select count(*)::int n from inventory where id = $1`, [gone.inv])).n === 0);
ok("its own picture is handed back for removal", Array.isArray(g1.images) && g1.images.length === 1);
// A sold product (order lines, passbook) with a picture shared by a past bill and one only it uses.
await q(`update products set is_active = true where id = $1`, [histProduct]);
const histInv = (await one(`select id from inventory where product_id = $1`, [histProduct])).id;
const billPic = (await one(`select image_url from order_items where product_id = $1 and image_url is not null limit 1`, [histProduct]))?.image_url ?? null;
const ownPic = "https://x.supabase.co/storage/v1/object/public/product-images/catalog/only-mine.webp";
await q(`update products set images = array_append(coalesce(images, '{}'), $2) where id = $1`, [histProduct, ownPic]);
await q(`update inventory set is_active = true where id = $1`, [histInv]);
await as(CUST); await q(`select public.clear_cart()`); await q(`select public.add_to_cart($1::uuid, 1)`, [histInv]); await as(ADMIN);
await q(`insert into wishlists (user_id, product_id) values ($1, $2) on conflict do nothing`, [CUST, histProduct]);
const before = await one(`select slug, barcode from products where id = $1`, [histProduct]);
const linesBefore = (await one(`select count(*)::int n, coalesce(sum(line_total), 0)::numeric t from order_items where product_id = $1`, [histProduct]));
const pbBefore2 = (await pb(histInv)).length;
const ph = (await one(`select count(*)::int n from price_history where product_id = $1`, [histProduct])).n;
const availBefore = (await bal(histInv)).available;
const g2 = (await one(`select public.admin_delete_product($1::uuid) r`, [histProduct])).r;
const after = await one(`select deleted_at, deleted_by, is_active, slug, image_url, images from products where id = $1`, [histProduct]);
ok("with records: removed from the catalogue, the row kept for its records", g2.mode === "removed" && after.deleted_at !== null && after.deleted_by === ADMIN && after.is_active === false);
ok("its web address is freed", after.slug !== before.slug && after.slug.includes("-deleted-"));
ok("every order line and bill amount is unchanged", (await one(`select count(*)::int n, coalesce(sum(line_total), 0)::numeric t from order_items where product_id = $1`, [histProduct])).n === linesBefore.n && String((await one(`select coalesce(sum(line_total), 0)::numeric t from order_items where product_id = $1`, [histProduct])).t) === String(linesBefore.t) && linesBefore.n > 0);
ok("available stock goes to zero through one recorded passbook entry, old entries untouched", (await bal(histInv)).available === 0 && (await pb(histInv)).length === pbBefore2 + (availBefore > 0 ? 1 : 0) && (await pb(histInv)).slice(0, pbBefore2).length === pbBefore2);
ok("its price history is kept", (await one(`select count(*)::int n from price_history where product_id = $1`, [histProduct])).n === ph);
ok("it leaves carts and wishlists", (await one(`select count(*)::int n from cart_items where inventory_id = $1`, [histInv])).n === 0 && (await one(`select count(*)::int n from wishlists where product_id = $1`, [histProduct])).n === 0);
ok("a picture a past bill shows is kept; one only it used is handed back and cleared", g2.images.includes(ownPic) && !(after.images ?? []).includes(ownPic) && (billPic === null || (!g2.images.includes(billPic))));
const ov3 = (await one(`select public.admin_inventory_overview(null, null, null, 500, 0) r`)).r;
ok("the inventory screen no longer lists it", !ov3.rows.some((x) => x.id === histInv));
ok("it is not in the shop", (await one(`select count(*)::int n from v_product_cards where id = $1`, [histProduct])).n === 0);
ok("it cannot be switched back on", /PRODUCT_DELETED/.test((await err(`update products set is_active = true where id = $1`, [histProduct])) ?? "") && /PRODUCT_DELETED/.test((await err(`update inventory set is_active = true where id = $1`, [histInv])) ?? "") && /PRODUCT_DELETED/.test((await err(`update products set deleted_at = null where id = $1`, [histProduct])) ?? ""));
ok("a hard delete is still refused, so nothing cascades", /PRODUCT_HAS_HISTORY/.test((await err(`delete from products where id = $1`, [histProduct])) ?? ""));
ok("a second delete is a no-op", (await one(`select public.admin_delete_product($1::uuid) r`, [histProduct])).r.already === true && (await pb(histInv)).length === pbBefore2 + (availBefore > 0 ? 1 : 0));
const victim = await mk("Customer Cannot Delete");
await as(CUST);
ok("a customer cannot call it", /FORBIDDEN/.test((await err(`select public.admin_delete_product($1::uuid)`, [victim.id])) ?? "") && (await one(`select count(*)::int n from products where id = $1`, [victim.id])).n === 1);
await as(ADMIN);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
