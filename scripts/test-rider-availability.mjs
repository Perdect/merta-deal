// 0078: a rider cannot go offline during a delivery; "go offline after current deliveries"; assignment rules.
// Loads every migration + seed into PGlite. Run from the project folder:
//   node scripts/test-rider-availability.mjs "$PWD"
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
await q(`update delivery_partners set is_online = false, current_lat = null, current_lng = null`);
await q(`update delivery_assignments set status = 'cancelled' where status in ('offered','accepted','picked_up')`);
await q(`update orders set status = 'cancelled' where status not in ('delivered','completed','cancelled','rejected')`);
const addr = (await one(`select id from addresses where user_id = $1 order by is_default desc limit 1`, [CUST])).id;
const inv = (await one(`select id from inventory where stock_qty > 60 and selling_price between 100 and 400 order by selling_price limit 1`)).id;


await q(`update settings set value = '2'::jsonb where key = 'rider_max_active_orders'`);
await q(`update settings set value = 'true'::jsonb where key = 'dispatch_offer_all_riders'`);
const riderId = async (uid) => (await one(`select id from delivery_partners where user_id = $1`, [uid])).id;
const R1 = await riderId(RIDER1), R2 = await riderId(RIDER2);
const dp = async (uid) => one(`select is_online, offline_after_deliveries f, status from delivery_partners where user_id = $1`, [uid]);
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
const deliver = async (uid, o, a) => {
  await as(uid); if ((await one(`select status from delivery_assignments where id = $1`, [a])).status === "accepted") await q(`select public.rider_pickup($1::uuid)`, [a]);
  await as(CUST); const c = (await fnv(`public.customer_delivery_code($1::uuid, true)`, [o])).code;
  await as(uid); return fnv(`public.verify_delivery_otp($1::uuid, $2, true)`, [a, c]);
};
const reset = async () => {
  await sys(`update delivery_assignments set status = 'cancelled' where status in ('offered','accepted','picked_up')`);
  await sys(`update orders set status = 'cancelled' where status not in ('delivered','completed','cancelled','rejected')`);
  await sys(`update delivery_partners set is_online = false, offline_after_deliveries = false, status = 'active'`);
};

console.log("\n0078: the Online switch with nothing in hand");
ok("the setting is inserted on", (await one(`select value from settings where key = 'rider_offline_blocked_on_delivery'`)).value === true);
await goOnline(RIDER1);
let r = await fnv(`public.rider_set_online(false)`);
ok("a rider with no delivery goes offline as before", r.ok === true && r.is_online === false && (await dp(RIDER1)).is_online === false);

console.log("\n0078: no going offline during a delivery");
await goOnline(RIDER1);
const o1 = await packed(); const a1 = await accept(RIDER1, o1);
const o2 = await packed();
ok("a second order is offered while the first is in hand", (await offer(RIDER1, o2))?.status === "offered");
await as(RIDER1);
let e = await err(`select public.rider_set_online(false)`);
ok("going offline with an accepted order is refused", /ACTIVE_DELIVERIES/.test(e ?? ""), e);
ok("the rider is still online", (await dp(RIDER1)).is_online === true);
ok("and the refusal did not close the open offer", (await offer(RIDER1, o2)).status === "offered");
e = await err(`update delivery_partners set is_online = false where user_id = $1`, [RIDER1]);
ok("a direct write to the row is refused too", /ACTIVE_DELIVERIES/.test(e ?? ""), e);
await q(`update delivery_partners set offline_after_deliveries = true where user_id = $1`, [RIDER1]);
ok("and the 'after deliveries' choice cannot be written directly", (await dp(RIDER1)).f === false);
await q(`select public.rider_pickup($1::uuid)`, [a1]);
e = await err(`select public.rider_set_online(false)`);
ok("still refused once the order is collected", /ACTIVE_DELIVERIES/.test(e ?? ""));
await sys(`update delivery_partners set last_seen_at = now() - interval '2 days', last_location_at = null where id = $1`, [R1]);
await sys(`select public._sleep_stale_riders()`);
ok("the stale-rider sweep leaves a rider on a delivery online", (await dp(RIDER1)).is_online === true);

console.log("\n0078: go offline after current deliveries");
await as(RIDER1); r = await fnv(`public.rider_set_offline_after(true)`);
ok("the choice is saved and the rider stays online", r.ok === true && r.offline_after === true && r.is_online === true && r.active === 1 && (await dp(RIDER1)).f === true);
ok("the open offer is closed", (await offer(RIDER1, o2)).status === "expired");
r = await fnv(`public.rider_set_offline_after(true)`);
ok("asking twice changes nothing", r.offline_after === true && (await dp(RIDER1)).is_online === true);
const o3 = await packed();
ok("a new packed order is not offered to a finishing rider", (await offer(RIDER1, o3)) == null && (await one(`select exception from orders where id = $1`, [o3])).exception === "no_rider");
await as(ADMIN); e = await err(`select public.admin_assign_rider($1::uuid, $2::uuid)`, [o3, R1]);
ok("an admin cannot hand them one either", /RIDER_FINISHING/.test(e ?? ""), e);
await goOnline(RIDER2);
ok("another online rider is offered the waiting orders", (await offer(RIDER2, o3))?.status === "offered" && (await offer(RIDER2, o2))?.status === "offered");
await as(RIDER1); r = await fnv(`public.rider_set_offline_after(false)`);
ok("the rider can cancel the choice", r.offline_after === false && (await dp(RIDER1)).f === false && (await dp(RIDER1)).is_online === true);
await sys(`select public.dispatch_pending()`);
await as(RIDER1); r = await fnv(`public.rider_set_offline_after(true)`);
ok("and choose it again", r.offline_after === true);

console.log("\n0078: two deliveries in hand");
await sys(`update delivery_partners set offline_after_deliveries = false where id = $1`, [R1]);
await sys(`update delivery_partners set is_online = false where id = $1`, [R2]);
await sys(`update delivery_assignments set status = 'expired' where status = 'offered'`);
await sys(`select public.dispatch_pending()`);
const a2 = await accept(RIDER1, o2);
await as(RIDER1); r = await fnv(`public.rider_set_offline_after(true)`);
ok("with two orders in hand the choice counts both", r.active === 2 && r.offline_after === true);
r = await deliver(RIDER1, o1, a1);
ok("delivering the first keeps the rider online and finishing", r.ok === true && (await dp(RIDER1)).is_online === true && (await dp(RIDER1)).f === true, JSON.stringify(r));
await as(RIDER1); e = await err(`select public.rider_set_online(false)`);
ok("and still not free to switch off", /ACTIVE_DELIVERIES/.test(e ?? ""));
r = await deliver(RIDER1, o2, a2);
let d = await dp(RIDER1);
ok("delivering the last one sets the rider offline and clears the choice", r.ok === true && d.is_online === false && d.f === false, JSON.stringify(d));
ok("the rider is told once", (await one(`select count(*)::int n from notifications where user_id = $1 and type = 'rider_offline' and title = 'You are offline now'`, [RIDER1])).n === 1);
ok("the order still waiting was not given to them", (await offer(RIDER1, o3)) == null || (await offer(RIDER1, o3)).status !== "offered");

console.log("\n0078: other ways a delivery ends");
await reset();
await goOnline(RIDER1);
r = await fnv(`public.rider_set_offline_after(true)`);
ok("with nothing in hand the choice is simply offline", r.is_online === false && r.offline_after === false && (await dp(RIDER1)).is_online === false);
await goOnline(RIDER1);
const o4 = await packed(); const a4 = await accept(RIDER1, o4);
await as(RIDER1); await q(`select public.rider_set_offline_after(true)`);
await as(ADMIN); await q(`select public.admin_unassign_rider($1::uuid, 'Rider could not come')`, [o4]);
d = await dp(RIDER1);
ok("an admin taking the last order back also ends the shift", d.is_online === false && d.f === false, JSON.stringify(d));
ok("and the order is not offered back to that rider", (await one(`select count(*)::int n from delivery_assignments where order_id = $1 and rider_id = $2 and status = 'offered'`, [o4, R1])).n === 0);

console.log("\n0078: who may accept, who may be assigned");
await reset();
await goOnline(RIDER1);
const o5 = await packed(); const off5 = await offer(RIDER1, o5);
await sys(`update delivery_partners set is_online = false where id = $1`, [R1]);
await as(RIDER1); e = await err(`select public.rider_respond_assignment($1::uuid, true)`, [off5.id]);
ok("an offline rider cannot accept", /RIDER_OFFLINE/.test(e ?? ""), e);
await sys(`update delivery_partners set is_online = true, status = 'suspended' where id = $1`, [R1]);
await as(RIDER1); e = await err(`select public.rider_respond_assignment($1::uuid, true)`, [off5.id]);
ok("a suspended rider cannot accept", /RIDER_NOT_ACTIVE/.test(e ?? ""), e);
await sys(`update delivery_partners set status = 'active', offline_after_deliveries = true where id = $1`, [R1]);
await as(RIDER1); e = await err(`select public.rider_respond_assignment($1::uuid, true)`, [off5.id]);
ok("a finishing rider cannot accept", /RIDER_FINISHING/.test(e ?? ""), e);
r = await fnv(`public.rider_respond_assignment($1::uuid, false)`, [off5.id]);
ok("but can still decline", r.status === "rejected");
await sys(`update delivery_partners set offline_after_deliveries = false where id = $1`, [R1]);
await reset(); await goOnline(RIDER1);
const o6 = await packed(); await accept(RIDER1, o6);
const o7 = await packed(); await accept(RIDER1, o7);
const o8 = await packed();
await as(ADMIN); e = await err(`select public.admin_assign_rider($1::uuid, $2::uuid)`, [o8, R1]);
ok("an admin cannot assign a rider who already holds the most orders", /RIDER_FULL/.test(e ?? ""), e);
e = await err(`select public.admin_assign_rider($1::uuid, $2::uuid)`, [o8, R2]);
ok("nor a rider who is offline", /RIDER_OFFLINE/.test(e ?? ""), e);
await as(ADMIN); const live = await fnv(`public.admin_live_riders()`);
ok("the live list says who can take an order", live.length === 1 && live[0].can_take === false && live[0].finishing === false && live[0].active_count === 2, JSON.stringify(live));

console.log("\n0078: staff, the system, the setting");
await sys(`update delivery_partners set is_online = false where id = $1`, [R1]);
ok("the system may set a rider offline whatever they hold", (await dp(RIDER1)).is_online === false);
await sys(`update delivery_partners set is_online = true where id = $1`, [R1]);
await as(ADMIN); await q(`update delivery_partners set is_online = false where id = $1`, [R1]);
ok("and so may an admin", (await dp(RIDER1)).is_online === false);
await sys(`update delivery_partners set is_online = true where id = $1`, [R1]);
await sys(`update settings set value = 'false'::jsonb where key = 'rider_offline_blocked_on_delivery'`);
await as(RIDER1); r = await fnv(`public.rider_set_online(false)`);
ok("with the setting off the switch works during a delivery, as before", r.is_online === false);
await sys(`update settings set value = 'true'::jsonb where key = 'rider_offline_blocked_on_delivery'`);
ok("anon cannot call the new function", (await one(`select has_function_privilege('anon', 'public.rider_set_offline_after(boolean)', 'execute') p`)).p === false);
ok("a signed-in rider can", (await one(`select has_function_privilege('authenticated', 'public.rider_set_offline_after(boolean)', 'execute') p`)).p === true);
await as(null);
await exec("0078 a third time", read("supabase/migrations/0078_rider_availability.sql"));
ok("the migration can be run again", (await one(`select count(*)::int n from pg_trigger where tgname = 'delivery_partners_availability_guard_trg'`)).n === 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
