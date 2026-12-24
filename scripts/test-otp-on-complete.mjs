// 0077: the delivery OTP is asked for by the rider's "Complete order" tap, after the money, not on arrival.
// Loads every migration + seed into PGlite. Run from the project folder:
//   node scripts/test-otp-on-complete.mjs "$PWD"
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

/** A cash order, packed, accepted and collected by this rider; `arrive` also marks "reached the customer". */
async function onTheWay(rider = RIDER1, arrive = true) {
  await as(CUST); await q(`select public.clear_cart()`); await q(`select public.add_to_cart($1::uuid, 2)`, [inv]);
  const o = (await fnv(`public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr])).order_id;
  await as(null); await q(`update delivery_partners set is_online = false`);
  await as(ADMIN); await q(`select public.fulfil_order($1::uuid, 'ready')`, [o]);
  await as(rider); await q(`select public.rider_set_online(true, 26.6480, 74.0325)`);
  const off = (await fnv(`public.rider_assignments(array['offered'])`)).find((x) => x.order.id === o);
  await q(`select public.rider_respond_assignment($1::uuid, true)`, [off.id]); await q(`select public.rider_pickup($1::uuid)`, [off.id]);
  if (arrive) await q(`select public.rider_mark_arrived($1::uuid, 'customer')`, [off.id]);
  return { o, a: off.id };
}
const state = async (a, rider = RIDER1) => { await as(rider); return fnv(`public.rider_delivery_otp_state($1::uuid)`, [a]); };
const ask = async (a, cash = false, upi = false, rider = RIDER1) => { await as(rider); return fnv(`public.rider_request_delivery_otp($1::uuid, $2, $3)`, [a, cash, upi]); };
const requests = async (o) => (await one(`select count(*)::int n from delivery_otp_events where order_id = $1 and event = 'requested'`, [o])).n;
const custCode = async (o) => { await as(CUST); return (await fnv(`public.customer_delivery_code($1::uuid, true)`, [o])).code; };
const finish = async (x, cash = true) => { const c = await custCode(x.o); await as(RIDER1); return fnv(`public.verify_delivery_otp($1::uuid, $2, $3)`, [x.a, c, cash]); };
const setPay = async (o, method, status) => { await as(null); await q(`update orders set payment_method = $2::public.payment_method, payment_status = $3::public.payment_status where id = $1`, [o, method, status]); };

console.log("\n0077: reaching the customer no longer sends the OTP");
ok("the setting is inserted on", (await one(`select value from settings where key = 'delivery_otp_send_on_complete'`)).value === true);
const A = await onTheWay();
let s = await state(A.a);
ok("arrival is recorded", s.arrived === true && s.applies === true);
ok("and no OTP has been asked for yet", s.sms.status === null && (await requests(A.o)) === 0, JSON.stringify(s.sms));
ok("the customer has no 'at your door' notice yet", (await one(`select count(*)::int n from notifications where type = 'delivery_code' and data ->> 'order_id' = $1`, [A.o])).n === 0);

console.log("\n0077: Complete order asks for it, after the money");
let r = await ask(A.a, false, false);
ok("without the payment tick it is refused (CASH_NOT_CONFIRMED)", r.ok === false && r.code === "CASH_NOT_CONFIRMED" && r.needs_cash === true, JSON.stringify(r));
ok("and nothing was asked for", (await requests(A.o)) === 0);
r = await ask(A.a, true, true);
ok("cash and UPI together is refused", r.ok === false && r.code === "CASH_NOT_CONFIRMED");
await as(RIDER2);
ok("another rider cannot ask", /FORBIDDEN|NOT_A_RIDER/.test((await err(`select public.rider_request_delivery_otp($1::uuid, true, false)`, [A.a])) ?? ""));
await as(CUST);
ok("nor can the customer", /NOT_A_RIDER|FORBIDDEN/.test((await err(`select public.rider_request_delivery_otp($1::uuid, true, false)`, [A.a])) ?? ""));
r = await ask(A.a, true, false);
ok("with the payment ticked the OTP is asked for", r.ok === true && r.requested === true, JSON.stringify(r));
s = await state(A.a);
ok("the request is waiting to be sent", s.sms.status === "pending" && (await requests(A.o)) === 1, JSON.stringify(s.sms));
ok("it is logged as asked by the Complete order tap", (await one(`select detail ->> 'kind' k from delivery_otp_events where order_id = $1 and event = 'requested'`, [A.o])).k === "complete");
ok("the customer is told once", (await one(`select count(*)::int n from notifications where type = 'delivery_code' and data ->> 'order_id' = $1`, [A.o])).n === 1);
r = await ask(A.a, true, false);
ok("a second tap changes nothing", r.ok === true && r.already === true && (await requests(A.o)) === 1, JSON.stringify(r));
r = await ask(A.a, false, true);
ok("nor a tap with UPI ticked instead", r.ok === true && r.already === true && (await requests(A.o)) === 1);
ok("the answer never carries a code", !/"code":\s*"\d{4,6}"/.test(JSON.stringify(r)) && !("otp" in r));
let v; await as(RIDER1); v = await fnv(`public.verify_delivery_otp($1::uuid, $2, true)`, [A.a, await custCode(A.o).then(async (c) => { await as(RIDER1); return c; })]);
ok("the customer's OTP then completes the delivery", v.ok === true, JSON.stringify(v));
r = await ask(A.a, true, false);
ok("after delivery a tap is answered INVALID_STATE", r.ok === false && r.code === "INVALID_STATE", JSON.stringify(r));

console.log("\n0077: online orders and the photo");
const B = await onTheWay();
await setPay(B.o, "upi", "pending");
r = await ask(B.a, true, false);
ok("an unpaid online order is refused (PAYMENT_PENDING), whatever the phone ticks", r.ok === false && r.code === "PAYMENT_PENDING" && (await requests(B.o)) === 0, JSON.stringify(r));
await setPay(B.o, "upi", "paid");
await as(null); await q(`update settings set value = 'true'::jsonb where key = 'delivery_photo_required'`);
r = await ask(B.a);
ok("with the photo required and missing it is refused (PROOF_REQUIRED)", r.ok === false && r.code === "PROOF_REQUIRED" && (await requests(B.o)) === 0, JSON.stringify(r));
await as(null); await q(`update settings set value = 'false'::jsonb where key = 'delivery_photo_required'`);
r = await ask(B.a);
ok("a paid online order needs no tick", r.ok === true && r.requested === true && (await requests(B.o)) === 1, JSON.stringify(r));
ok("and it completes with the customer's OTP", (await finish(B, false)).ok === true);

console.log("\n0077: a tap without a recorded arrival, and the old order of things");
const C = await onTheWay(RIDER1, false);
s = await state(C.a);
ok("no arrival recorded yet", s.arrived === false);
r = await ask(C.a, true, false);
s = await state(C.a);
ok("the tap records the arrival and asks for the OTP", r.ok === true && s.arrived === true && s.sms.status === "pending");
await as(RIDER1); r = await fnv(`public.rider_resend_delivery_otp($1::uuid)`, [C.a]);
ok("a resend straight after adds no second request while the first is still going out", (await requests(C.o)) === 1, JSON.stringify(r));
ok("the delivery completes", (await finish(C)).ok === true);
await as(null); await q(`update settings set value = 'false'::jsonb where key = 'delivery_otp_send_on_complete'`);
const D = await onTheWay();
s = await state(D.a);
ok("with the setting off, reaching the customer asks for the OTP as before", s.sms.status === "pending" && (await requests(D.o)) === 1);
ok("logged as asked on arrival", (await one(`select detail ->> 'kind' k from delivery_otp_events where order_id = $1 and event = 'requested'`, [D.o])).k === "arrival");
r = await ask(D.a, true, false);
ok("and the Complete order tap adds nothing", r.ok === true && r.already === true && (await requests(D.o)) === 1);
await finish(D);
await as(null); await q(`delete from settings where key = 'delivery_otp_send_on_complete'`);
const E = await onTheWay();
ok("with the setting missing, arrival asks for the OTP (the old rule is the fallback)", (await state(E.a)).sms.status === "pending");
ok("anon cannot call it", (await one(`select has_function_privilege('anon', 'public.rider_request_delivery_otp(uuid, boolean, boolean)', 'execute') p`)).p === false);
try { await db.exec(read("supabase/migrations/0077_delivery_otp_on_complete.sql")); ok("0077 can be applied again", (await one(`select value from settings where key = 'delivery_otp_send_on_complete'`)).value === true); } catch (e) { ok("0077 can be applied again", false, e.message); }

console.log("\n0077: the site says at once that the SMS did not go");
const F = await onTheWay();
await ask(F.a, true, false);
ok("the request is waiting", (await state(F.a)).sms.status === "pending");
await as(RIDER2);
ok("another rider cannot mark it", /FORBIDDEN|NOT_A_RIDER/.test((await err(`select public.rider_delivery_otp_unsent($1::uuid)`, [F.a])) ?? ""));
await as(RIDER1); r = await fnv(`public.rider_delivery_otp_unsent($1::uuid)`, [F.a]);
s = await state(F.a);
ok("the rider's session records it as not available, straight away", r.ok === true && s.sms.status === "unavailable" && s.sms.live === false, JSON.stringify({ r, sms: s.sms }));
await as(CUST); const cs = await fnv(`public.customer_delivery_code($1::uuid, false)`, [F.o]);
ok("the customer's screen reads the same, no minute of 'sending'", cs.sms?.status === "unavailable", JSON.stringify(cs.sms));
ok("it is in the trail, marked as coming from the rider's session", (await one(`select detail ->> 'via' v from delivery_otp_events where order_id = $1 and event = 'sms_unavailable'`, [F.o]))?.v === "rider_session");
await as(RIDER1); r = await fnv(`public.rider_delivery_otp_unsent($1::uuid, 'failed')`, [F.a]);
ok("a second call changes nothing", r.ok === false && (await state(F.a)).sms.status === "unavailable");
ok("the delivery still completes with the customer's OTP", (await finish(F)).ok === true);
const G = await onTheWay();
await ask(G.a, true, false);
await as(null); await q(`update order_secrets set sms_status = 'sent', sms_status_at = now() where order_id = $1`, [G.o]);
await as(RIDER1); r = await fnv(`public.rider_delivery_otp_unsent($1::uuid)`, [G.a]);
ok("an SMS that was sent can never be marked as not sent", r.ok === false && (await state(G.a)).sms.status === "sent", JSON.stringify(r));
await as(null); await q(`update order_secrets set sms_status = 'queued' where order_id = $1`, [G.o]);
await as(RIDER1); r = await fnv(`public.rider_delivery_otp_unsent($1::uuid)`, [G.a]);
ok("nor one that is being sent right now", r.ok === false);
ok("anon cannot call it", (await one(`select has_function_privilege('anon', 'public.rider_delivery_otp_unsent(uuid, text)', 'execute') p`)).p === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
