// 0080: staff mark a packed order delivered when no rider holds it (admin_mark_delivered).
// Loads every migration + seed into PGlite. Run from the project folder:
//   node scripts/test-mark-delivered.mjs "$PWD"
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
await exec("0074 again", read("supabase/migrations/0074_delivery_proof.sql"));
await exec("0077 again", read("supabase/migrations/0077_delivery_otp_on_complete.sql"));
await exec("0078 again", read("supabase/migrations/0078_rider_availability.sql"));
await exec("0079 again", read("supabase/migrations/0079_delivery_hardening.sql"));
await exec("0080 again", read("supabase/migrations/0080_staff_mark_delivered.sql"));
console.log(`loaded ${migrations.length} migrations + seed`);

let pass = 0, fail = 0;
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const ok = (name, cond, detail = "") => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name} ${detail}`); } };
const as = async (uid) => db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
const err = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
const fnv = async (sql, params) => (await one(`select ${sql} as r`, params)).r;
const ADMIN = "10000000-0000-4000-8000-000000000001";
const CUST = "30000000-0000-4000-8000-000000000002";
const RIDER1 = "40000000-0000-4000-8000-000000000001", RIDER2 = "40000000-0000-4000-8000-000000000002";

await q(`update settings set value = '{"open":"00:00","close":"23:59"}'::jsonb where key = 'business_hours'`);
await q(`update settings set value = 'true'::jsonb where key = 'business_open'`);
await q(`update settings set value = '[]'::jsonb where key = 'dispatch_preferred_riders'`);
await q(`update settings set value = '2'::jsonb where key = 'rider_max_active_orders'`);
await q(`update settings set value = 'true'::jsonb where key = 'dispatch_offer_all_riders'`);
await q(`update delivery_partners set is_online = false, current_lat = null, current_lng = null`);
await q(`update delivery_assignments set status = 'cancelled' where status in ('offered','accepted','picked_up')`);
await q(`update orders set status = 'cancelled' where status not in ('delivered','completed','cancelled','rejected')`);
const addr = (await one(`select id from addresses where user_id = $1 order by is_default desc limit 1`, [CUST])).id;
const inv = (await one(`select id from inventory where stock_qty > 60 and selling_price between 100 and 400 order by selling_price limit 1`)).id;
const riderId = async (uid) => (await one(`select id from delivery_partners where user_id = $1`, [uid])).id;
const R1 = await riderId(RIDER1), R2 = await riderId(RIDER2);
const sys = async (sql, params) => { await as(null); return q(sql, params); };
const goOnline = async (uid) => { await as(uid); await q(`select public.rider_set_online(true, 26.6480, 74.0325)`); };
const packed = async () => {
  await as(CUST); await q(`select public.clear_cart()`); await q(`select public.add_to_cart($1::uuid, 2)`, [inv]);
  const o = (await fnv(`public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr])).order_id;
  await as(ADMIN); await q(`select public.fulfil_order($1::uuid, 'ready')`, [o]);
  return o;
};
const offer = async (uid, o) => one(`select a.id, a.status from delivery_assignments a join delivery_partners d on d.id = a.rider_id where d.user_id = $1 and a.order_id = $2 order by a.created_at desc limit 1`, [uid, o]);
const accept = async (uid, o) => { const a = await offer(uid, o); await as(uid); await q(`select public.rider_respond_assignment($1::uuid, true)`, [a.id]); return a.id; };
const ord = async (o) => one(`select status, exception, payment_status from orders where id = $1`, [o]);
const reset = async () => {
  await sys(`update delivery_assignments set status = 'cancelled' where status in ('offered','accepted','picked_up')`);
  await sys(`update orders set status = 'cancelled' where status not in ('delivered','completed','cancelled','rejected')`);
  await sys(`update delivery_partners set is_online = false, offline_after_deliveries = false, status = 'active'`);
};
const can = async (role, fn) => (await one(`select has_function_privilege($1, $2, 'execute') as r`, [role, fn])).r;
const def = async (fn) => (await one(`select pg_get_functiondef($1::regprocedure) as d`, [fn])).d;


const stock = async () => one(`select stock_qty, reserved_qty from inventory where id = $1`, [inv]);
const mark = (o, reason, money = false, by = "cash") => fnv(`public.admin_mark_delivered($1::uuid, $2, $3, $4)`, [o, reason, money, by]);
const markErr = (o, reason, money = false, by = "cash") => err(`select public.admin_mark_delivered($1::uuid, $2, $3, $4)`, [o, reason, money, by]);
const FN = "public.admin_mark_delivered(uuid, text, boolean, text)";

const due0 = Number((await fnv(`public._rider_cash($1::uuid)`, [R1])).due);
console.log("\n0080: who may mark an order delivered");
ok("a visitor cannot call it, a signed-in account can reach it", !(await can("anon", FN)) && (await can("authenticated", FN)));
let o1 = await packed();
await as(CUST); ok("a customer is refused", /FORBIDDEN/.test(await markErr(o1, "Handed over at the shop counter", true) ?? ""));
await as(RIDER1); ok("a rider is refused", /FORBIDDEN/.test(await markErr(o1, "Handed over at the shop counter", true) ?? ""));
ok("the order is still packed", (await ord(o1)).status === "ready_for_pickup");

console.log("\n0080: what is needed");
await as(ADMIN);
ok("a reason is needed", /DELIVERED_REASON_REQUIRED/.test(await markErr(o1, "short", true) ?? ""));
ok("cash on delivery needs the money confirmed", /CASH_NOT_CONFIRMED/.test(await markErr(o1, "Customer collected it from the shop", false) ?? ""));
ok("only cash or UPI", /INVALID_PAYMENT_MODE/.test(await markErr(o1, "Customer collected it from the shop", true, "card") ?? ""));
ok("nothing changed after the refusals", (await ord(o1)).status === "ready_for_pickup" && (await ord(o1)).payment_status === "cod_pending");

console.log("\n0080: a packed cash order, money with the shop");
const s0 = await stock();
const total = Number((await one(`select total from orders where id = $1`, [o1])).total);
const r1 = await mark(o1, "Customer collected it from the shop", true, "cash");
ok("answers delivered", r1.ok === true && r1.status === "delivered");
let st = await one(`select status, payment_status, exception, stock_state, delivered_at from orders where id = $1`, [o1]);
ok("the order is delivered and paid as cash on delivery", st.status === "delivered" && st.payment_status === "cod_collected" && st.delivered_at != null);
ok("stock is finalised", st.stock_state === "finalised");
const s1 = await stock();
ok("the reserved units left the shelf for good", Number(s1.reserved_qty) === Number(s0.reserved_qty) - 2 && Number(s1.stock_qty) === Number(s0.stock_qty));
const k = await one(`select rider_id, assignment_id, amount, confirmed_via, collected_by, collected_mode from cod_collections where order_id = $1`, [o1]);
ok("the cash is booked to the shop, not to a rider", k && k.rider_id == null && k.assignment_id == null && Number(k.amount) === total && k.confirmed_via === "staff" && k.collected_by === ADMIN && k.collected_mode === "cash");
const pay = await one(`select status, collected_by from payments where order_id = $1`, [o1]);
ok("the payment row says collected by the admin", pay.status === "cod_collected" && pay.collected_by === ADMIN);
const cash1 = await fnv(`public._rider_cash($1::uuid)`, [R1]);
ok("no rider owes this cash", Number(cash1.due) === due0, `${cash1.due} vs ${due0}`);
const au = await one(`select actor_id, after_data from audit_logs where action = 'delivery.marked_delivered_by_staff' and entity_id = $1`, [o1]);
ok("audited with the admin and the reason", au && au.actor_id === ADMIN && au.after_data.reason === "Customer collected it from the shop" && au.after_data.paid_by === "cash");
const ev = await one(`select actor, detail from delivery_otp_events where order_id = $1 and event = 'support_completed'`, [o1]);
ok("the delivery trail records a staff completion", ev && ev.detail.kind === "staff_no_rider");
ok("the status history has one delivered row", (await q(`select 1 from order_status_history where order_id = $1 and status = 'delivered'`, [o1])).length === 1);
ok("the customer is told", (await q(`select 1 from notifications where user_id = $1 and data ->> 'order_id' = $2 and created_at > now() - interval '1 minute'`, [CUST, o1])).length >= 1);
const again = await mark(o1, "Customer collected it from the shop", true, "cash");
ok("a second tap answers already and changes nothing", again.already === true && (await q(`select 1 from audit_logs where action = 'delivery.marked_delivered_by_staff' and entity_id = $1`, [o1])).length === 1 && Number((await stock()).reserved_qty) === Number(s1.reserved_qty));

console.log("\n0080: paid by UPI to the shop");
await reset();
const o2 = await packed(); await as(ADMIN);
await mark(o2, "Owner delivered it, customer paid by UPI", true, "upi");
const k2 = await one(`select collected_mode, upi_verified_at, upi_verified_by from cod_collections where order_id = $1`, [o2]);
ok("recorded as UPI and already confirmed", k2.collected_mode === "upi" && k2.upi_verified_at != null && k2.upi_verified_by === ADMIN);
ok("it does not wait under UPI to check", !JSON.stringify(await fnv(`public.admin_pending_upi()`)).includes(o2));

console.log("\n0080: a rider is involved");
await reset();
await goOnline(RIDER1);
const o3 = await packed();
await sys(`select public.dispatch_pending()`);
await as(ADMIN);
ok("an open request is no obstacle", (await offer(RIDER1, o3))?.status === "offered");
const o3b = await packed(); await sys(`select public.dispatch_pending()`);
const a3 = await accept(RIDER1, o3b);
await as(ADMIN);
ok("a rider who accepted must be unassigned first", /RIDER_ON_ORDER/.test(await markErr(o3b, "Owner delivered it himself", true) ?? ""));
await as(RIDER1); await q(`select public.rider_pickup($1::uuid)`, [a3]);
await as(ADMIN);
ok("a collected order is not closed here", /RIDER_HAS_ORDER/.test(await markErr(o3b, "Owner delivered it himself", true) ?? ""));
await mark(o3, "Owner delivered it himself", true, "cash");
ok("the open request is closed when staff mark it delivered", (await offer(RIDER1, o3)).status === "cancelled" && (await ord(o3)).status === "delivered");

console.log("\n0080: after a failed delivery attempt");
await as(RIDER1); await q(`select public.rider_mark_arrived($1::uuid, 'customer')`, [a3]);
await q(`select public.rider_report_failed_delivery($1::uuid, 'customer_unreachable', null)`, [a3]);
ok("the order waits under delivery problems", (await ord(o3b)).status === "ready_for_pickup" && (await ord(o3b)).exception === "delivery_failed");
await as(ADMIN); await mark(o3b, "Rider handed it over later, cash given to the shop", true, "cash");
st = await ord(o3b);
ok("it is delivered and the flag is gone", st.status === "delivered" && st.exception == null && st.payment_status === "cod_collected");
ok("the rider who failed owes no cash for it", Number((await fnv(`public._rider_cash($1::uuid)`, [R1])).due) === due0);

console.log("\n0080: not packed, not paid");
await reset();
await as(CUST); await q(`select public.clear_cart()`); await q(`select public.add_to_cart($1::uuid, 2)`, [inv]);
const o4 = (await fnv(`public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr])).order_id;
await as(ADMIN);
ok("an order that is not packed is refused", /NOT_PACKED_YET/.test(await markErr(o4, "Owner delivered it himself", true) ?? ""));
const o5 = await packed();
await sys(`update orders set payment_method = 'upi', payment_status = 'pending' where id = $1`, [o5]);
await as(ADMIN);
ok("an unpaid online order is refused", /PAYMENT_PENDING/.test(await markErr(o5, "Owner delivered it himself", false) ?? ""));
await sys(`update orders set payment_status = 'paid' where id = $1`, [o5]);
await as(ADMIN); await mark(o5, "Owner delivered it himself", false);
st = await ord(o5);
ok("a paid online order is delivered with no cash record", st.status === "delivered" && st.payment_status === "paid" && (await q(`select 1 from cod_collections where order_id = $1`, [o5])).length === 0);
ok("an unknown order is refused", /ORDER_NOT_FOUND/.test(await markErr("00000000-0000-4000-8000-00000000dead", "Owner delivered it himself", true) ?? ""));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
