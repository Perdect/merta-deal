// The money as the rider app is told it (0075) and the two gaps closed by 0076: the customer hears once when
// their order needs a decision, and a refund is marked done only on a confirmation, for money really held.
// Loads every migration + seed into PGlite. Run from the project folder:
//   node scripts/test-payment-states.mjs "$PWD"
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
await exec("storage stub", `create schema storage; create table storage.objects (bucket_id text, name text, owner_id uuid, metadata jsonb, created_at timestamptz default now());`);
console.log(`loaded ${migrations.length} migrations + seed`);

let pass = 0, fail = 0;
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const ok = (name, cond, detail = "") => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name} ${detail}`); } };
const as = async (uid) => db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
const err = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
const fnv = async (sql, params) => (await one(`select ${sql} as r`, params)).r;
const asRole = async (role, uid, sql, params) => { await as(uid); await db.exec(`set role ${role}`); try { return { rows: (await db.query(sql, params)).rows, error: null }; } catch (e) { return { rows: [], error: e.message }; } finally { await db.exec(`reset role`); } };
const ADMIN = "10000000-0000-4000-8000-000000000001";
const CUST = "30000000-0000-4000-8000-000000000002", CUST2 = "30000000-0000-4000-8000-000000000003";
const RIDER1 = "40000000-0000-4000-8000-000000000001", RIDER2 = "40000000-0000-4000-8000-000000000002";

await q(`update settings set value = '{"open":"00:00","close":"23:59"}'::jsonb where key = 'business_hours'`);
await q(`update settings set value = 'true'::jsonb where key = 'business_open'`);
await q(`update settings set value = '[]'::jsonb where key = 'dispatch_preferred_riders'`);
await q(`update delivery_partners set is_online = false, current_lat = null, current_lng = null`);
await q(`update delivery_assignments set status = 'cancelled' where status in ('offered','accepted','picked_up')`);
await q(`update orders set status = 'cancelled' where status not in ('delivered','completed','cancelled','rejected')`);
const addr = (await one(`select id from addresses where user_id = $1 order by is_default desc limit 1`, [CUST])).id;
const inv = (await one(`select id from inventory where stock_qty > 60 and selling_price between 100 and 400 order by selling_price limit 1`)).id;

/** A cash order, packed, accepted, collected and at the customer's door with this rider. */
async function atTheDoor(rider = RIDER1) {
  await as(CUST); await q(`select public.clear_cart()`); await q(`select public.add_to_cart($1::uuid, 2)`, [inv]);
  const o = (await fnv(`public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr])).order_id;
  // Nobody is online while it is packed, so the only request made is the one to this rider.
  await as(null); await q(`update delivery_partners set is_online = false`);
  await as(ADMIN); await q(`select public.fulfil_order($1::uuid, 'ready')`, [o]);
  await as(rider); await q(`select public.rider_set_online(true, 26.6480, 74.0325)`);
  const off = (await fnv(`public.rider_assignments(array['offered'])`)).find((x) => x.order.id === o);
  await q(`select public.rider_respond_assignment($1::uuid, true)`, [off.id]); await q(`select public.rider_pickup($1::uuid)`, [off.id]);
  await q(`select public.rider_mark_arrived($1::uuid, 'customer')`, [off.id]);
  return { o, a: off.id };
}
const code = async (o) => { await as(CUST); return (await fnv(`public.customer_delivery_code($1::uuid, true)`, [o])).code; };
const verify = async (a, c, rider = RIDER1) => { await as(rider); return fnv(`public.verify_delivery_otp($1::uuid, $2, true)`, [a, c]); };

const mine = async (a, rider = RIDER1) => { await as(rider); return (await fnv(`public.rider_assignments(array['offered','accepted','picked_up'])`)).find((x) => x.id === a); };
const setPay = async (o, method, status) => { await as(null); await q(`update orders set payment_method = $2::public.payment_method, payment_status = $3::public.payment_status where id = $1`, [o, method, status]); await q(`update payments set method = $2::public.payment_method, status = $3::public.payment_status where order_id = $1`, [o, method, status]); };
const notif = async (type, o, uid) => (await one(`select count(*)::int n from notifications where type = $1 and data ->> 'order_id' = $2 and user_id = $3`, [type, o, uid])).n;

console.log("\n0075: what the rider app is told about the money");
const A = await atTheDoor();
let r = await mine(A.a);
ok("cash on delivery: the status is the order's own and it is never 'confirmed online'", r.order.payment_method === "cod" && r.order.payment_status === "cod_pending" && r.order.payment_confirmed === false && Number(r.cod_amount) > 0);
await setPay(A.o, "upi", "pending");
r = await mine(A.a);
ok("an online order still pending is not confirmed", r.order.payment_status === "pending" && r.order.payment_confirmed === false);
let v = await verify(A.a, await code(A.o));
ok("and the server refuses to complete it (PAYMENT_PENDING), the same test the field mirrors", v.ok === false && v.code === "PAYMENT_PENDING");
ok("ticking 'cash received' from the phone does not get an unpaid online order through", (await one(`select status, payment_status from orders where id = $1`, [A.o])).status === "out_for_delivery" && (await one(`select payment_status from orders where id = $1`, [A.o])).payment_status === "pending");
await setPay(A.o, "razorpay", "failed");
r = await mine(A.a);
ok("a failed payment is reported as failed, not confirmed", r.order.payment_status === "failed" && r.order.payment_confirmed === false);
await setPay(A.o, "upi", "refunded");
ok("a refunded payment is not confirmed", (await mine(A.a)).order.payment_confirmed === false);
await setPay(A.o, "upi", "authorized");
ok("an authorised payment counts as confirmed", (await mine(A.a)).order.payment_confirmed === true);
await setPay(A.o, "upi", "paid");
r = await mine(A.a);
ok("a paid online order is confirmed", r.order.payment_status === "paid" && r.order.payment_confirmed === true);
v = await verify(A.a, await code(A.o));
ok("and the customer's code completes it", v.ok === true, JSON.stringify(v));
ok("the rider cannot write the payment state", /permission denied|violates row-level|0 rows|FORBIDDEN/i.test((await asRole("authenticated", RIDER1, `update orders set payment_status = 'paid' where id = $1 returning id`, [A.o])).error ?? "0 rows") );
try { await db.exec(read("supabase/migrations/0075_rider_payment_state.sql")); ok("0075 can be applied a second time", true); } catch (e) { ok("0075 can be applied a second time", false, e.message); }

console.log("\n0076: the customer hears once when their order needs a decision");
await as(null); await q(`delete from notifications`);
const place = async () => { await as(CUST); await q(`select public.clear_cart()`); await q(`select public.add_to_cart($1::uuid, 2)`, [inv]); return (await fnv(`public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr])).order_id; };
const sweep = async () => { await as(null); return fnv(`public.order_sla_sweep()`); };
const R = await place();
await as(null); await q(`update orders set created_at = created_at - interval '90 minutes', confirmed_at = confirmed_at - interval '90 minutes', promised_at = promised_at - interval '90 minutes' where id = $1`, [R]);
let sw = await sweep();
const ro = await one(`select status, review_at, review_reason from orders where id = $1`, [R]);
ok("a confirmed order late for over an hour is flagged for a person, not cancelled", ro.review_at !== null && !["cancelled", "rejected"].includes(ro.status), JSON.stringify({ ro, sw }));
ok("the customer gets one 'we are checking your order' message", (await one(`select count(*)::int n from notifications where user_id = $1 and data ->> 'order_id' = $2 and type = 'order_checking'`, [CUST, R])).n === 1);
ok("it is in the timing log", (await one(`select decision from order_sla_events where order_id = $1 and event_key = 'customer_review'`, [R]))?.decision === "notified_customer");
await sweep(); await sweep();
await as(null); await q(`update orders set created_at = created_at - interval '200 minutes' where id = $1`, [R]);
await sweep();
ok("more sweeps and a second flag (now also 'old') do not message the customer again", (await one(`select count(*)::int n from notifications where user_id = $1 and data ->> 'order_id' = $2 and type = 'order_checking'`, [CUST, R])).n === 1 && (await one(`select count(*)::int n from order_sla_events where order_id = $1 and decision = 'flagged_review'`, [R])).n >= 2);
await as(null); await q(`update settings set value = 'false'::jsonb where key = 'order_sla_customer_review_notice'`);
const R2 = await place();
await as(null); await q(`update orders set created_at = created_at - interval '90 minutes', confirmed_at = confirmed_at - interval '90 minutes', promised_at = promised_at - interval '90 minutes' where id = $1`, [R2]);
await sweep();
ok("with the switch off the order is still flagged but the customer is not messaged", (await one(`select review_at from orders where id = $1`, [R2])).review_at !== null && (await one(`select count(*)::int n from notifications where user_id = $1 and data ->> 'order_id' = $2 and type = 'order_checking'`, [CUST, R2])).n === 0);
await as(null); await q(`update settings set value = 'true'::jsonb where key = 'order_sla_customer_review_notice'`);

/** The site's own server (the webhook and the refund route): the service role, with its JWT role claim. */
const asService = async (sql, params) => { await as(null); await db.query(`select set_config('request.jwt.claim.role', 'service_role', false)`); await db.exec(`set role service_role`); try { return await q(sql, params); } finally { await db.exec(`reset role`); await db.query(`select set_config('request.jwt.claim.role', '', false)`); } };
console.log("\n0076: refunds");
const C = await place();
const total = Number((await one(`select total from orders where id = $1`, [C])).total);
await as(ADMIN);
ok("a cash order that took no money cannot be marked refunded", /NOTHING_TO_REFUND/.test((await err(`select public.mark_refund_processed($1::uuid, 'manual:UTR1', $2)`, [C, total])) ?? ""));
ok("and no refund can be requested for it", /NOTHING_TO_REFUND/.test((await err(`select public.mark_refund_requested($1::uuid, 'rfnd_1', $2)`, [C, total])) ?? ""));
ok("its payment state is untouched", (await one(`select payment_status from orders where id = $1`, [C])).payment_status === "cod_pending");
await setPay(C, "upi", "paid");
await as(ADMIN);
ok("a refund needs a reference", /REFUND_REFERENCE_REQUIRED/.test((await err(`select public.mark_refund_processed($1::uuid, '  ', $2)`, [C, total])) ?? ""));
ok("the amount cannot be zero", /INVALID_AMOUNT/.test((await err(`select public.mark_refund_processed($1::uuid, 'manual:UTR1', 0)`, [C])) ?? ""));
ok("or more than was paid", /REFUND_TOO_LARGE/.test((await err(`select public.mark_refund_processed($1::uuid, 'manual:UTR1', $2)`, [C, total + 1])) ?? ""));
const rq = await fnv(`public.mark_refund_requested($1::uuid, 'rfnd_abc', $2)`, [C, total]);
let p = await one(`select status, refund_id, refund_requested_at, refund_amount from payments where order_id = $1`, [C]);
ok("a requested refund is recorded but nothing is marked refunded", rq.ok === true && rq.already === false && p.status === "paid" && p.refund_id === "rfnd_abc" && p.refund_requested_at !== null && Number(p.refund_amount) === 0 && (await one(`select payment_status from orders where id = $1`, [C])).payment_status === "paid");
ok("the customer is told it has started, not that it is done", (await one(`select count(*)::int n from notifications where user_id = $1 and type = 'refund' and data ->> 'order_id' = $2 and title = 'Refund started'`, [CUST, C])).n === 1 && (await one(`select count(*)::int n from notifications where user_id = $1 and type = 'refund' and data ->> 'order_id' = $2 and title = 'Refund processed'`, [CUST, C])).n === 0);
await as(ADMIN);
ok("asking again with the same id changes nothing", (await fnv(`public.mark_refund_requested($1::uuid, 'rfnd_abc', $2)`, [C, total])).already === true && (await one(`select count(*)::int n from notifications where user_id = $1 and type = 'refund' and data ->> 'order_id' = $2`, [CUST, C])).n === 1);
await asService(`select public.mark_refund_processed($1::uuid, 'rfnd_abc', $2)`, [C, total]);
p = await one(`select status, refund_requested_at, refund_amount, refund_required from payments where order_id = $1`, [C]);
ok("the provider's confirmation marks it refunded", p.status === "refunded" && p.refund_requested_at === null && Number(p.refund_amount) === total && (await one(`select payment_status from orders where id = $1`, [C])).payment_status === "refunded");
await asService(`select public.mark_refund_processed($1::uuid, 'rfnd_abc', $2)`, [C, total]);
ok("the same confirmation twice tells the customer once", (await one(`select count(*)::int n from notifications where user_id = $1 and type = 'refund' and data ->> 'order_id' = $2 and title = 'Refund processed'`, [CUST, C])).n === 1);
ok("a customer cannot record a refund", /FORBIDDEN/.test((await asRole("authenticated", CUST, `select public.mark_refund_processed($1::uuid, 'manual:X', 1)`, [C])).error ?? ""));
ok("a rider cannot either", /FORBIDDEN/.test((await asRole("authenticated", RIDER1, `select public.mark_refund_requested($1::uuid, 'x', 1)`, [C])).error ?? ""));
const D = await atTheDoor();
v = await verify(D.a, await code(D.o));
await as(ADMIN);
ok("cash a rider really collected can be recorded as returned, with its reference", v.ok === true && (await err(`select public.mark_refund_processed($1::uuid, 'manual:UTR9', 1)`, [D.o])) === null && (await one(`select payment_status from orders where id = $1`, [D.o])).payment_status === "partially_refunded");
try { await db.exec(read("supabase/migrations/0076_delay_notices_and_refunds.sql")); ok("0076 can be applied a second time", true); } catch (e) { ok("0076 can be applied a second time", false, e.message); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
