// 0079: delivery flow hardening (closed internal functions, direct-write guard, audit noise, part refunds,
// failed delivery, sign-out, unreachable rider, what a customer can read).
// Loads every migration + seed into PGlite. Run from the project folder:
//   node scripts/test-delivery-hardening.mjs "$PWD"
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

console.log("\n0079: internal functions are closed to clients");
for (const fn of ["public._set_order_status(uuid, public.order_status, text)", "public._handle_refund_on_cancel(uuid)", "public.get_setting(text)"]) {
  ok(`${fn.split("(")[0].replace("public.", "")} is not callable by a visitor or a signed-in user`, !(await can("anon", fn)) && !(await can("authenticated", fn)));
}
for (const fn of ["public.cancel_order(uuid, text)", "public.mark_order_completed(uuid)", "public.auto_dispatch(uuid)"]) {
  ok(`${fn.split("(")[0].replace("public.", "")}: signed-in yes, visitor no`, !(await can("anon", fn)) && (await can("authenticated", fn)));
}
ok("admins have no direct write policy on orders or payments", (await q(`select 1 from pg_policies where schemaname = 'public' and policyname in ('orders_admin_update', 'payments_admin')`)).length === 0);
// The functions that use them still work (they run as their owner): a full order goes through below.

console.log("\n0079: a rider's availability and position cannot be written straight to the row");
await goOnline(RIDER1);
const before = await one(`select is_online, last_seen_at, current_lat, vehicle_number from delivery_partners where id = $1`, [R1]);
await as(RIDER1);
let e = null;
try { await db.exec(`begin; set local role authenticated; update public.delivery_partners set is_online = false, last_seen_at = '2099-01-01', last_location_at = '2099-01-01', current_lat = 1, current_lng = 2, offline_after_deliveries = true, vehicle_number = 'RJ21 TEST 1' where id = '${R1}'; commit;`); }
catch (x) { e = x.message; await db.exec("rollback").catch(() => {}); }
let after = await one(`select is_online, last_seen_at, last_location_at, current_lat, offline_after_deliveries f, vehicle_number from delivery_partners where id = $1`, [R1]);
ok("the direct write itself is accepted", e == null, e ?? "");
ok("online state, check-in time and position are unchanged", after.is_online === true && +new Date(after.last_seen_at) === +new Date(before.last_seen_at) && Number(after.current_lat) === Number(before.current_lat) && new Date(after.last_location_at).getFullYear() < 2090 && after.f === false, JSON.stringify(after));
ok("the rider's own details still save", after.vehicle_number === "RJ21 TEST 1");
await as(RIDER1); await q(`select public.record_rider_location(26.65, 74.03, 12, null, null)`);
ok("the app's own location call still moves the rider", Number((await one(`select current_lat from delivery_partners where id = $1`, [R1])).current_lat) === 26.65);
await as(ADMIN); await q(`update delivery_partners set vehicle_number = 'RJ21 ADMIN 1' where id = $1`, [R1]);
ok("staff edits are not touched", (await one(`select vehicle_number from delivery_partners where id = $1`, [R1])).vehicle_number === "RJ21 ADMIN 1");

console.log("\n0079: the audit trail skips heartbeats");
const auditCount = async () => Number((await one(`select count(*) c from audit_logs where entity = 'delivery_partners' and entity_id = $1`, [R1])).c);
let n0 = await auditCount();
await as(RIDER1); await q(`select public.record_rider_location(26.651, 74.031, 10, null, null)`); await q(`select public.rider_assignments()`);
ok("a GPS fix and an app check-in write no audit row", (await auditCount()) === n0, `${n0} -> ${await auditCount()}`);
await as(RIDER1); await q(`select public.rider_set_online(false)`);
ok("going offline is still audited", (await auditCount()) === n0 + 1);

console.log("\n0079: part refund and zero-total cash");
const core = await def("public._verify_delivery_otp_core(uuid, text, boolean, boolean)"), reqDef = await def("public.rider_request_delivery_otp(uuid, boolean, boolean)");
ok("verify accepts a part-refunded online order", core.includes("not in ('paid', 'authorized', 'partially_refunded')") && core.includes("coalesce(o.total, 0) > 0 and not v_cash"));
ok("Send OTP accepts it too", reqDef.includes("not in ('paid', 'authorized', 'partially_refunded')") && reqDef.includes("coalesce(o.total, 0) > 0 and not v_cash"));
await reset(); await goOnline(RIDER1);
const op = await packed(); const ap = await accept(RIDER1, op);
await as(RIDER1); await q(`select public.rider_pickup($1::uuid)`, [ap]);
await sys(`update orders set payment_method = 'upi', payment_status = 'partially_refunded' where id = $1`, [op]);
await as(RIDER1);
let r = (await fnv(`public.rider_assignments()`)).find((x) => x.id === ap);
ok("the rider's list calls a part-refunded online order confirmed", r?.order?.payment_confirmed === true, JSON.stringify(r?.order?.payment_status));
r = await fnv(`public.rider_request_delivery_otp($1::uuid, false, false)`, [ap]);
ok("Send OTP is not refused for payment", r.ok === true || r.code !== "PAYMENT_PENDING", JSON.stringify(r));
await as(CUST); const code = (await fnv(`public.customer_delivery_code($1::uuid, true)`, [op])).code;
await as(RIDER1); r = await fnv(`public.verify_delivery_otp($1::uuid, $2, false, false)`, [ap, code]);
ok("and the delivery completes with the customer's OTP", r.ok === true && r.status === "delivered", JSON.stringify(r));
await sys(`update orders set payment_status = 'refunded' where id = $1`, [op]);
// a fully refunded order stays blocked
await reset(); await goOnline(RIDER1);
const of = await packed(); const af = await accept(RIDER1, of);
await as(RIDER1); await q(`select public.rider_pickup($1::uuid)`, [af]);
await sys(`update orders set payment_method = 'upi', payment_status = 'refunded' where id = $1`, [of]);
await as(RIDER1); r = await fnv(`public.rider_request_delivery_otp($1::uuid, false, false)`, [af]);
ok("a fully refunded order is still refused", r.ok === false && r.code === "PAYMENT_PENDING", JSON.stringify(r));
await sys(`update orders set payment_method = 'cod', payment_status = 'cod_pending', total = 0 where id = $1`, [of]);
await as(RIDER1); r = await fnv(`public.rider_request_delivery_otp($1::uuid, false, false)`, [af]);
ok("a cash order with nothing to pay needs no cash tick", r.code !== "CASH_NOT_CONFIRMED", JSON.stringify(r));
ok("a part refund is judged against what was paid", (await def("public.mark_refund_processed(uuid, text, numeric, jsonb)")).includes("p_amount >= pay.amount then 'refunded'"));

console.log("\n0079: can't complete this delivery");
await reset(); await goOnline(RIDER1); await goOnline(RIDER2);
const o1 = await packed(); const a1 = await accept(RIDER1, o1);
const custNotes = async (o) => Number((await one(`select count(*) c from notifications where user_id = $1 and type = 'delivery_failed' and data ->> 'order_id' = $2`, [CUST, o])).c);
await as(RIDER1); r = await fnv(`public.rider_report_failed_delivery($1::uuid, 'vehicle_breakdown', null)`, [a1]);
ok("handing back before collecting is a release", r.ok === true && r.released === true, JSON.stringify(r));
let o = await ord(o1);
ok("the order has no problem flag and the customer is told nothing", o.exception !== "delivery_failed" && (await custNotes(o1)) === 0, JSON.stringify(o));
ok("it is offered to the other rider, not back to the one who released it", (await offer(RIDER2, o1))?.status === "offered" && (await offer(RIDER1, o1)).status === "rejected");
await as(RIDER1); r = await fnv(`public.rider_report_failed_delivery($1::uuid, 'vehicle_breakdown', null)`, [a1]);
ok("the same report again answers 'already'", r.ok === true && r.already === true, JSON.stringify(r));
const a2 = await accept(RIDER2, o1);
await as(RIDER2); await q(`select public.rider_pickup($1::uuid)`, [a2]);
e = await err(`select public.rider_report_failed_delivery($1::uuid, 'made_up', null)`, [a2]);
ok("an unknown reason is refused", /INVALID_REASON/.test(e ?? ""));
r = await fnv(`public.rider_report_failed_delivery($1::uuid, 'emergency', 'Family emergency')`, [a2]);
o = await ord(o1);
ok("after collecting it is a failed delivery", r.ok === true && !r.released && o.status === "ready_for_pickup" && o.exception === "delivery_failed", JSON.stringify(o));
ok("the customer is told once", (await custNotes(o1)) === 1);
r = await fnv(`public.rider_report_failed_delivery($1::uuid, 'emergency', null)`, [a2]);
ok("a repeat answers 'already' and tells nobody again", r.already === true && (await custNotes(o1)) === 1);
await sys(`select public.dispatch_pending()`);
ok("the sweep does not offer it again by itself", (await q(`select 1 from delivery_assignments where order_id = $1 and status = 'offered'`, [o1])).length === 0);
await as(ADMIN); await sys(`update delivery_assignments set status = 'expired' where order_id = $1 and status = 'rejected' and rider_id = $2`, [o1, R1]);
await as(ADMIN); await q(`select public.auto_dispatch($1::uuid)`, [o1]);
ok("a person sending it out again still works", (await q(`select 1 from delivery_assignments where order_id = $1 and status = 'offered'`, [o1])).length > 0);

console.log("\n0079: signing out");
await reset(); await goOnline(RIDER1);
const o5 = await packed();
ok("an offer is open", (await offer(RIDER1, o5))?.status === "offered");
await as(RIDER1); r = await fnv(`public.rider_before_sign_out()`);
ok("with nothing in hand the rider goes offline and the offer closes", r.ok === true && r.active === 0 && r.went_offline === true && (await offer(RIDER1, o5)).status === "expired" && (await one(`select is_online from delivery_partners where id = $1`, [R1])).is_online === false, JSON.stringify(r));
await goOnline(RIDER1); const a5 = await accept(RIDER1, o5);
const adminNotes = async () => Number((await one(`select count(*) c from notifications where user_id = $1 and type = 'rider_unreachable' and data ->> 'kind' = 'signed_out'`, [ADMIN])).c);
const nA = await adminNotes();
await as(RIDER1); r = await fnv(`public.rider_before_sign_out()`);
ok("holding an order: nothing changes about it", r.active === 1 && r.went_offline === false && (await one(`select status from delivery_assignments where id = $1`, [a5])).status === "accepted" && (await one(`select is_online from delivery_partners where id = $1`, [R1])).is_online === true, JSON.stringify(r));
ok("staff are told and it is audited", (await adminNotes()) === nA + 1 && (await q(`select 1 from audit_logs where action = 'rider.signed_out_on_delivery' and entity_id = $1`, [R1])).length === 1);
await as(RIDER1); await fnv(`public.rider_before_sign_out()`);
ok("a second tap does not tell them again", (await adminNotes()) === nA + 1);
await as(CUST); r = await fnv(`public.rider_before_sign_out()`);
ok("someone who is not a rider gets a plain answer", r.ok === true && r.active === 0);

console.log("\n0079: a rider on a delivery who goes quiet");
ok("the setting is inserted (10 minutes)", Number((await one(`select value from settings where key = 'rider_unreachable_minutes'`)).value) === 10);
const quietNotes = async () => Number((await one(`select count(*) c from notifications where user_id = $1 and type = 'rider_unreachable' and data ->> 'order_id' = $2`, [ADMIN, o5])).c);
await sys(`select public.run_order_housekeeping()`);
ok("a rider heard a moment ago is not flagged", (await ord(o5)).exception == null && (await quietNotes()) === 0);
await sys(`update delivery_partners set last_seen_at = now() - interval '30 minutes', last_location_at = now() - interval '30 minutes' where id = $1`, [R1]);
await sys(`update delivery_assignments set responded_at = now() - interval '40 minutes' where id = $1`, [a5]);
r = (await sys(`select public.run_order_housekeeping() as r`))[0].r;
ok("thirty minutes of silence flags the order and tells the admins", r.riders_unreachable === 1 && (await ord(o5)).exception === "rider_unreachable" && (await quietNotes()) === 1, JSON.stringify(r.riders_unreachable));
ok("the event is on the order's record", (await one(`select facts from order_sla_events where order_id = $1 and rule = 'rider_unreachable'`, [o5]))?.facts?.kind === "no_contact");
await sys(`select public.run_order_housekeeping()`);
ok("the next sweep does not tell them again", (await quietNotes()) === 1);
await sys(`update delivery_partners set last_seen_at = now() where id = $1`, [R1]);
await sys(`select public.run_order_housekeeping()`);
ok("the app checking in without a location is its own notice", (await quietNotes()) === 2 && (await q(`select 1 from order_sla_events where order_id = $1 and facts ->> 'kind' = 'no_gps'`, [o5])).length === 1);
await as(RIDER1); await q(`select public.record_rider_location(26.65, 74.03, 12, null, null)`);
await sys(`select public.run_order_housekeeping()`);
ok("a fresh location clears the flag", (await ord(o5)).exception == null);
await sys(`update delivery_partners set last_seen_at = now() - interval '33 minutes', last_location_at = now() - interval '33 minutes' where id = $1`, [R1]);
await sys(`update settings set value = '0'::jsonb where key = 'rider_unreachable_minutes'`);
await sys(`select public.run_order_housekeeping()`);
ok("0 switches the check off", (await ord(o5)).exception == null && (await quietNotes()) === 2);
await sys(`update settings set value = '10'::jsonb where key = 'rider_unreachable_minutes'`);
await sys(`select public.run_order_housekeeping()`);
ok("a new silence is flagged again", (await ord(o5)).exception === "rider_unreachable" && (await quietNotes()) === 3);
await as(RIDER1); await q(`select public.rider_pickup($1::uuid)`, [a5]);
await as(CUST); const c5 = (await fnv(`public.customer_delivery_code($1::uuid, true)`, [o5])).code;
await as(RIDER1); r = await fnv(`public.verify_delivery_otp($1::uuid, $2, true)`, [a5, c5]);
ok("a delivered order carries no flag", r.ok === true && (await ord(o5)).exception == null && (await ord(o5)).status === "delivered", JSON.stringify(r));

console.log("\n0079: what others can read");
await reset(); await goOnline(RIDER1);
const o7 = await packed(); const a7 = await accept(RIDER1, o7);
await as(RIDER1); await q(`select public.record_rider_location(26.65, 74.03, 12, null, null)`);
await as(CUST);
ok("the customer cannot read the rider's row", (await fnv(`public.can_view_rider($1::uuid)`, [R1])) === false);
ok("but can follow the location of their own active delivery", (await fnv(`public.can_view_rider_locations($1::uuid)`, [a7])) === true);
ok("tracking still returns the rider and the position", (await fnv(`public.order_tracking($1::uuid)`, [o7]))?.assignment?.last_location != null);
await as(RIDER2); ok("another rider cannot", (await fnv(`public.can_view_rider_locations($1::uuid)`, [a7])) === false);
await sys(`update delivery_assignments set status = 'cancelled' where id = $1`, [a7]);
await as(CUST); ok("once the delivery is over the trail is closed to the customer", (await fnv(`public.can_view_rider_locations($1::uuid)`, [a7])) === false);
await as(RIDER1); ok("the rider and staff still can", (await fnv(`public.can_view_rider_locations($1::uuid)`, [a7])) === true);

console.log("\n0078: the rider board");
await reset(); await goOnline(RIDER1);
const o8 = await packed(); await accept(RIDER1, o8);
await sys(`update delivery_partners set is_online = false where id = $1`, [R1]);
await as(ADMIN); r = (await fnv(`public.admin_live_riders()`)).find((x) => x.id === R1);
ok("a rider who is offline but holds an order stays on the board", r != null && r.is_online === false && r.active_count === 1 && r.can_take === false, JSON.stringify(r));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
