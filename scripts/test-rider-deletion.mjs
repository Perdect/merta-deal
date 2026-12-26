// 0084: a delivery partner's account deletion. Public request (no account), in-app request (the session is
// the proof), staff verification, blockers, the deletion itself (sign-in erased in place, personal data gone,
// delivery / cash / earning / payout records all still there), cancel and reject, and who may call what.
// Loads every migration + seed into PGlite. Run from the project folder:
//   node scripts/test-rider-deletion.mjs "$PWD"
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
// The parts of Supabase Auth the local stand-in lacks, shaped like the real ones (refresh_tokens.user_id is text there).
await exec("auth extras", `
  alter table auth.users add column if not exists banned_until timestamptz;
  alter table auth.users add column if not exists phone_change text default '';
  alter table auth.users add column if not exists last_sign_in_at timestamptz;
  alter table auth.users add column if not exists confirmed_at timestamptz generated always as (least(email_confirmed_at, phone_confirmed_at)) stored;
  create table if not exists auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz default now());
  create table if not exists auth.refresh_tokens (id bigserial primary key, token text, user_id varchar(255), session_id uuid references auth.sessions(id) on delete cascade, revoked boolean default false);`);
const migrations = fs.readdirSync(`${root}/supabase/migrations`).filter((f) => f.endsWith(".sql")).sort();
for (const f of migrations) await exec(f, read(`supabase/migrations/${f}`).replace(/create extension if not exists "(pgcrypto|unaccent)"[^;]*;/g, ""));
await exec("seed", read("supabase/seed.sql"));
await exec("0084 again", read("supabase/migrations/0084_rider_account_deletion.sql"));   // safe to run twice
console.log(`loaded ${migrations.length} migrations + seed`);

let pass = 0, fail = 0;
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const ok = (name, cond, detail = "") => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name} ${detail ?? ""}`); } };
const as = async (uid, role) => { await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]); await db.query(`select set_config('request.jwt.claim.role', $1, false)`, [role ?? (uid ? "authenticated" : "anon")]); };
const err = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
const fnv = async (sql, params) => (await one(`select ${sql} as r`, params)).r;
const sys = async (sql, params) => { await as(null, "service_role"); return q(sql, params); };
const ADMIN = "10000000-0000-4000-8000-000000000001", CUST = "30000000-0000-4000-8000-000000000002";
const RIDER1 = "40000000-0000-4000-8000-000000000001", RIDER2 = "40000000-0000-4000-8000-000000000002";
const NEW_RIDER = "50000000-0000-4000-8000-0000000000d1", TWIN = "50000000-0000-4000-8000-0000000000d2";

// ---- a shop that is open, no deliveries in hand, both seed riders approved and offline
await sys(`update settings set value = '{"open":"00:00","close":"23:59"}'::jsonb where key = 'business_hours'`);
await sys(`update settings set value = 'true'::jsonb where key = 'business_open'`);
await sys(`update settings set value = '[]'::jsonb where key = 'dispatch_preferred_riders'`);
await sys(`update settings set value = '2'::jsonb where key = 'rider_max_active_orders'`);
await sys(`update settings set value = 'true'::jsonb where key = 'dispatch_offer_all_riders'`);
await sys(`update delivery_assignments set status = 'cancelled' where status in ('offered','accepted','picked_up')`);
await sys(`update orders set status = 'cancelled' where status not in ('delivered','completed','cancelled','rejected')`);
await sys(`update delivery_partners set is_online = false, current_lat = null, current_lng = null, status = 'active'`);
// As in production: a rider's sign-in is the email + password staff created; the mobile is on the profile only
// (the seed gives every sign-in a proved mobile, which is the shopping kind of sign-in).
await sys(`update auth.users set phone = null, phone_confirmed_at = null where id in ($1, $2)`, [RIDER1, RIDER2]);
const addr = (await one(`select id from addresses where user_id = $1 order by is_default desc limit 1`, [CUST])).id;
const inv = (await one(`select id from inventory where stock_qty > 60 and selling_price between 100 and 400 order by selling_price limit 1`)).id;
const riderId = async (uid) => (await one(`select id from delivery_partners where user_id = $1`, [uid])).id;
const R1 = await riderId(RIDER1), R2 = await riderId(RIDER2);
const phoneOf = async (uid) => (await one(`select phone from profiles where id = $1`, [uid])).phone;
const P1 = await phoneOf(RIDER1), P2 = await phoneOf(RIDER2);
const E1 = (await one(`select email from auth.users where id = $1`, [RIDER1])).email;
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
const req = async (id) => one(`select * from rider_deletion_requests where id = $1`, [id]);
const openFor = async (partner) => one(`select * from rider_deletion_requests where partner_id = $1 and status in ('pending','verified','processing')`, [partner]);
const reqCount = async () => (await one(`select count(*)::int c from rider_deletion_requests`)).c;
const adminList = async (status = null) => { await as(ADMIN); return fnv(`public.admin_rider_deletion_requests($1)`, [status]); };

// ---- a twin shopping account for rider 1 (same mobile, proved by OTP): it must never be touched
await sys(`insert into auth.users (id, email, phone, phone_confirmed_at) values ($1, null, $2, now())`, [TWIN, `91${P1}`]);
await sys(`insert into public.profiles (id, full_name, role, phone) values ($1, 'Twin Shopper', 'customer', $2) on conflict (id) do update set full_name = 'Twin Shopper', phone = excluded.phone`, [TWIN, P1]);
await sys(`insert into public.addresses (user_id, full_name, phone, house, street, area, pincode) values ($1, 'Twin Shopper', $2, '12', 'Main Road', 'Civil Line', '341510')`, [TWIN, P1]);
const twinBefore = JSON.stringify([await one(`select * from auth.users where id = $1`, [TWIN]), await one(`select * from profiles where id = $1`, [TWIN]), await q(`select * from addresses where user_id = $1`, [TWIN])]);

console.log("\nSettings and the table");
ok("the public setting for the stated days is inserted as 0 (no time stated)", (await one(`select value, is_public from settings where key = 'rider_account_deletion_days'`))?.value === 0 && (await one(`select is_public p from settings where key = 'rider_account_deletion_days'`)).p === true);
ok("it is part of the public settings (which is how the public page knows the feature is on)", (await fnv(`public.public_settings()`)).rider_account_deletion_days === 0);
ok("the rate limits are settings, not public", (await one(`select count(*)::int c from settings where key in ('rider_deletion_hourly_limit','rider_deletion_contact_daily_limit') and not is_public`)).c === 2);
ok("RLS is on and the only policy is admins-read", (await one(`select relrowsecurity rs from pg_class where relname = 'rider_deletion_requests'`)).rs === true
  && (await one(`select count(*)::int c from pg_policies where tablename = 'rider_deletion_requests'`)).c === 1 && /is_admin/.test((await one(`select qual from pg_policies where tablename = 'rider_deletion_requests'`)).qual));
const priv = await one(`select has_table_privilege('anon', 'public.rider_deletion_requests', 'select') a, has_table_privilege('authenticated', 'public.rider_deletion_requests', 'insert') b,
  has_table_privilege('authenticated', 'public.rider_deletion_requests', 'update') c, has_table_privilege('authenticated', 'public.rider_deletion_requests', 'delete') d`);
ok("anon cannot read the table; signed-in users cannot write it", priv.a === false && priv.b === false && priv.c === false && priv.d === false, JSON.stringify(priv));

console.log("\nPublic request (no account)");
await as(null);
ok("a missing name is refused", /Enter your name/.test((await err(`select public.submit_rider_deletion_request('', $1, null)`, [P2])) ?? ""));
ok("a bad mobile number is refused", /10-digit/.test((await err(`select public.submit_rider_deletion_request('Mukesh', '12345', null)`)) ?? ""));
ok("a bad email is refused", /valid email/.test((await err(`select public.submit_rider_deletion_request('Mukesh', 'not@an-email', null)`)) ?? ""));
ok("nothing was stored by the refusals", (await reqCount()) === 0);
const aMatch = await fnv(`public.submit_rider_deletion_request('Mukesh Gurjar', $1, '  Leaving the city  ')`, [`+91 ${P2.slice(0, 5)} ${P2.slice(5)}`]);
const aNone = await fnv(`public.submit_rider_deletion_request('Nobody Here', '9876500000', null)`);
ok("the answer is the same whether or not a delivery partner matched", JSON.stringify(aMatch) === JSON.stringify(aNone) && JSON.stringify(aMatch) === '{"ok":true}', JSON.stringify([aMatch, aNone]));
await as(null, "service_role");
const webR2 = await openFor(R2);
ok("the matching request is stored pending, matched by the registered mobile, normalised", webR2?.status === "pending" && webR2.source === "web" && webR2.matched_by === "auto" && webR2.contact === P2 && webR2.contact_kind === "mobile" && webR2.reason === "Leaving the city" && webR2.verified_at === null, JSON.stringify(webR2));
const webNone = await one(`select * from rider_deletion_requests where contact = '9876500000'`);
ok("the other one is stored pending with no rider", webNone?.status === "pending" && webNone.partner_id === null && webNone.matched_by === null);
ok("admins are told once per request", (await one(`select count(*)::int c from notifications where type = 'rider_deletion' and user_id = $1`, [ADMIN])).c === 2);
ok("the alert does not carry the name or the number", !(await q(`select title, body, data from notifications where type = 'rider_deletion'`)).some((n) => new RegExp(`Mukesh|${P2}|9876500000`).test(JSON.stringify(n))));
await as(null);
const aDup = await fnv(`public.submit_rider_deletion_request('Mukesh G', $1, null)`, [P2]);
ok("a second request for the same contact gets the same answer and stores nothing", JSON.stringify(aDup) === '{"ok":true}' && (await reqCount()) === 2);
const aEmail = await fnv(`public.submit_rider_deletion_request('Mukesh Gurjar', 'Rider2@MertaDeal.in', null)`);
ok("the same rider by sign-in email: same answer, nothing new (their request is already open)", JSON.stringify(aEmail) === '{"ok":true}' && (await reqCount()) === 2);
const aTwin = await fnv(`public.submit_rider_deletion_request('Suresh Kumar', $1, null)`, [P1]);
await as(null, "service_role");
const webR1 = await openFor(R1);
ok("a mobile that is also on a shopping account still matches the one delivery partner", JSON.stringify(aTwin) === '{"ok":true}' && webR1?.partner_id === R1 && webR1.status === "pending");
// per-contact limit: three in 24 hours, even when the earlier ones were closed
await sys(`update rider_deletion_requests set status = 'rejected' where contact = '9876500000'`);
await as(null); await q(`select public.submit_rider_deletion_request('Nobody Here', '9876500000', null)`);
await sys(`update rider_deletion_requests set status = 'rejected' where contact = '9876500000'`);
await as(null); await q(`select public.submit_rider_deletion_request('Nobody Here', '9876500000', null)`);
await sys(`update rider_deletion_requests set status = 'rejected' where contact = '9876500000'`);
await as(null);
ok("the same contact is refused after the daily limit", /several requests for this contact/.test((await err(`select public.submit_rider_deletion_request('Nobody Here', '9876500000', null)`)) ?? ""));
await sys(`update settings set value = to_jsonb((select count(*) from rider_deletion_requests where source = 'web')) where key = 'rider_deletion_hourly_limit'`);
await as(null);
ok("the page is refused above the hourly limit", /cannot take more requests/.test((await err(`select public.submit_rider_deletion_request('Someone Else', '9876511111', null)`)) ?? ""));
await sys(`update settings set value = '20'::jsonb where key = 'rider_deletion_hourly_limit'`);
const beforeRetry = await reqCount();
await as(null);
const unmatchedAnswer = await fnv(`public.submit_rider_deletion_request('Typed Wrong', '9876522222', 'I am the new rider')`);
ok("after the limit is lifted a request goes through again", unmatchedAnswer.ok === true && (await reqCount()) === beforeRetry + 1);
await as(null, "service_role");
const webUnmatched = await one(`select * from rider_deletion_requests where contact = '9876522222'`);

console.log("\nWho may call what");
const fp = async (role, sig) => (await one(`select has_function_privilege($1, $2, 'execute') p`, [role, sig])).p;
const internal = ["public._rider_deletion_plan(uuid)", "public._rider_deletion_files(uuid)", "public._rider_deletion_erase_sign_in(uuid, text)", "public._rider_deletion_scrub_audit(uuid, uuid, text[])",
  "public._rider_deletion_mask(text, text)", "public._rider_deletion_label(uuid)", "public.delivery_partners_deleted_guard()", "public.profiles_deleted_rider_guard()"];
let leaks = [];
for (const s of internal) for (const role of ["anon", "authenticated"]) if (await fp(role, s)) leaks.push(`${role} ${s}`);
ok("anon and authenticated cannot call any internal function", leaks.length === 0, leaks.join("; "));
const staffFns = ["public.admin_rider_deletion_requests(text)", "public.admin_match_rider_deletion(uuid, uuid)", "public.admin_verify_rider_deletion(uuid, text, text)", "public.admin_start_rider_deletion(uuid)",
  "public.admin_reject_rider_deletion(uuid, text)", "public.admin_execute_rider_deletion(uuid)", "public.admin_record_rider_deletion_files(uuid, jsonb, jsonb)"];
const riderFns = ["public.rider_my_account_deletion()", "public.rider_request_account_deletion(text)", "public.rider_cancel_account_deletion()"];
leaks = [];
for (const s of [...staffFns, ...riderFns]) if (await fp("anon", s)) leaks.push(s);
ok("anon cannot call the staff or the rider functions", leaks.length === 0, leaks.join("; "));
ok("anon can call the public request", (await fp("anon", "public.submit_rider_deletion_request(text, text, text)")) === true);
await as(CUST);
const forbidden = [];
for (const [sql, params] of [
  [`select public.admin_rider_deletion_requests()`, []], [`select public.admin_match_rider_deletion($1::uuid, $2::uuid)`, [webUnmatched.id, R2]],
  [`select public.admin_verify_rider_deletion($1::uuid, 'in_person', 'Met the rider at the shop today')`, [webR2.id]], [`select public.admin_start_rider_deletion($1::uuid)`, [webR2.id]],
  [`select public.admin_reject_rider_deletion($1::uuid, 'Not the rider, wrong number')`, [webR2.id]], [`select public.admin_execute_rider_deletion($1::uuid)`, [webR2.id]],
  [`select public.admin_record_rider_deletion_files($1::uuid, '[]'::jsonb, '[]'::jsonb)`, [webR2.id]],
]) if (!/FORBIDDEN/.test((await err(sql, params)) ?? "")) forbidden.push(sql);
ok("a signed-in customer is refused by every staff function", forbidden.length === 0, forbidden.join("; "));
ok("a customer is not a rider for the rider functions", /NOT_A_RIDER/.test((await err(`select public.rider_request_account_deletion(null)`)) ?? "") && /NOT_A_RIDER/.test((await err(`select public.rider_my_account_deletion()`)) ?? ""));
await as(RIDER2);
ok("a rider is refused by the staff functions too", /FORBIDDEN/.test((await err(`select public.admin_execute_rider_deletion($1::uuid)`, [webR2.id])) ?? "") && /FORBIDDEN/.test((await err(`select public.admin_rider_deletion_requests()`)) ?? ""));
ok("nothing changed", (await req(webR2.id)).status === "pending");

console.log("\nStaff: verify, match, reject");
let list = await adminList();
const rowR2 = list.requests.find((x) => x.id === webR2.id);
ok("the list shows the contact masked, the matched rider and that the typed number is the registered one", rowR2.contact_masked === `******${P2.slice(-4)}` && !JSON.stringify({ ...rowR2, partner: null }).includes(P2) && rowR2.partner.id === R2 && rowR2.typed_matches_registered === true, JSON.stringify(rowR2));
ok("an open request carries its plan (blockers, keep, remove)", Array.isArray(rowR2.plan.blockers) && typeof rowR2.plan.keep.assignments === "number" && typeof rowR2.plan.remove.gps_points === "number");
ok("the riders a request can be matched to are listed", list.riders.some((x) => x.id === R1) && list.riders.some((x) => x.id === R2));
ok("an unmatched request cannot be verified", /RIDER_DELETE_NO_MATCH/.test((await err(`select public.admin_verify_rider_deletion($1::uuid, 'in_person', 'Met the rider at the shop today')`, [webUnmatched.id])) ?? ""));
ok("a short note is refused", /at least 10 characters/.test((await err(`select public.admin_verify_rider_deletion($1::uuid, 'call_registered_number', 'ok')`, [webR2.id])) ?? ""));
ok("an unknown method is refused", /Choose how you confirmed/.test((await err(`select public.admin_verify_rider_deletion($1::uuid, 'sms_code', 'Sent a code and they read it back')`, [webR2.id])) ?? ""));
ok("nothing is deleted or started before verification", /Confirm that the request comes from the rider/.test((await err(`select public.admin_execute_rider_deletion($1::uuid)`, [webR2.id])) ?? "") && /Confirm that the request/.test((await err(`select public.admin_start_rider_deletion($1::uuid)`, [webR2.id])) ?? ""));
const v = await fnv(`public.admin_verify_rider_deletion($1::uuid, 'call_registered_number', 'Called the number on the rider record, he confirmed')`, [webR2.id]);
const vr = await req(webR2.id);
ok("staff verify by calling the registered number: who, when and how are recorded", v.ok === true && v.already === false && vr.status === "verified" && vr.verified_by === ADMIN && vr.verified_via === "call_registered_number" && vr.verified_at !== null && /Called the number/.test(vr.verification_note));
ok("the verification is audited without the note", (await one(`select after_data from audit_logs where action = 'rider.deletion_verified' and entity_id = $1`, [webR2.id])).after_data.method === "call_registered_number" && !/Called the number/.test(JSON.stringify(await q(`select * from audit_logs where action = 'rider.deletion_verified'`))));
ok("verifying twice answers already", (await fnv(`public.admin_verify_rider_deletion($1::uuid, 'in_person', 'Met the rider at the shop today')`, [webR2.id])).already === true && (await req(webR2.id)).verified_via === "call_registered_number");
// a rider added later whose form had the wrong number: staff match it by hand
await sys(`insert into auth.users (id, email) values ($1, 'new-rider-0084@example.com')`, [NEW_RIDER]);
await sys(`insert into public.profiles (id, full_name, role, phone) values ($1, 'Typed Wrong', 'rider', '9812300001') on conflict (id) do update set full_name = 'Typed Wrong', role = 'rider', phone = '9812300001'`, [NEW_RIDER]);
await sys(`insert into public.delivery_partners (user_id, status) values ($1, 'active') on conflict (user_id) do update set status = 'active'`, [NEW_RIDER]);
const R3 = await riderId(NEW_RIDER);
await as(ADMIN);
ok("a request cannot be matched to a rider who already has one open", /already has a deletion request open/.test((await err(`select public.admin_match_rider_deletion($1::uuid, $2::uuid)`, [webUnmatched.id, R2])) ?? ""));
await q(`select public.admin_match_rider_deletion($1::uuid, $2::uuid)`, [webUnmatched.id, R3]);
list = await adminList("open");
const rowR3 = list.requests.find((x) => x.id === webUnmatched.id);
ok("matched by hand: the list says the typed number is NOT the registered one", rowR3.partner.id === R3 && rowR3.matched_by === "staff" && rowR3.typed_matches_registered === false);
ok("a verified request can no longer be re-matched", /still waiting to be verified/.test((await err(`select public.admin_match_rider_deletion($1::uuid, $2::uuid)`, [webR2.id, R3])) ?? ""));
await sys(`update profiles set phone = null where id = $1`, [NEW_RIDER]);
await as(ADMIN);
ok("no number on record: a call cannot be the proof", /no mobile number on record/.test((await err(`select public.admin_verify_rider_deletion($1::uuid, 'call_registered_number', 'Called the number typed in the form')`, [webUnmatched.id])) ?? ""));
ok("a short rejection reason is refused", /at least 10 characters/.test((await err(`select public.admin_reject_rider_deletion($1::uuid, 'no')`, [webUnmatched.id])) ?? ""));
const rej = await fnv(`public.admin_reject_rider_deletion($1::uuid, 'Could not reach the rider to confirm')`, [webUnmatched.id]);
const rejRow = await req(webUnmatched.id);
ok("a request can be rejected with a reason", rej.status === "rejected" && rejRow.status === "rejected" && rejRow.rejected_by === ADMIN && /Could not reach/.test(rejRow.reject_reason));
ok("a rejected request cannot be verified or deleted", /closed/.test((await err(`select public.admin_verify_rider_deletion($1::uuid, 'in_person', 'Met the rider at the shop today')`, [webUnmatched.id])) ?? "") && /closed/.test((await err(`select public.admin_execute_rider_deletion($1::uuid)`, [webUnmatched.id])) ?? ""));
ok("the rider of a rejected web request is not messaged (someone else may have typed it)", (await one(`select count(*)::int c from notifications where user_id = $1 and type = 'rider_deletion'`, [NEW_RIDER])).c === 0);
ok("rejecting changed nothing on the rider", (await one(`select status::text s, deleted_at d from delivery_partners where id = $1`, [R3])).s === "active");

console.log("\nIn the rider app");
await as(RIDER2);
let mine = await fnv(`public.rider_my_account_deletion()`);
ok("the rider reads their own request state", mine.supported === true && mine.request.status === "verified" && mine.request.open === true && mine.days === 0 && !("contact" in mine.request));
const canc = await fnv(`public.rider_cancel_account_deletion()`);
ok("the rider can withdraw a request (changed my mind)", canc.cancelled === true && (await req(webR2.id)).status === "cancelled" && (await req(webR2.id)).cancelled_at !== null);
ok("withdrawing again is harmless", (await fnv(`public.rider_cancel_account_deletion()`)).cancelled === false);
ok("the withdrawn request cannot be deleted by staff", /closed/.test((await (async () => { await as(ADMIN); return err(`select public.admin_execute_rider_deletion($1::uuid)`, [webR2.id]); })()) ?? ""));
ok("rider 2 is untouched", (await one(`select status::text s, deleted_at d from delivery_partners where id = $1`, [R2])).d === null && (await one(`select email from auth.users where id = $1`, [RIDER2])).email === "rider2@mertadeal.in");

// rider 1: a pending web request exists (typed by anyone). With a delivery in hand the app refuses.
await goOnline(RIDER1);
const o1 = await packed(); const a1 = await accept(RIDER1, o1);
const o2 = await packed();
ok("(setup) a second order is on offer to rider 1", (await offer(RIDER1, o2))?.status === "offered");
await as(RIDER1);
let e = await err(`select public.rider_request_account_deletion('Moving away')`);
ok("asking with an active delivery is refused: ACTIVE_DELIVERIES", /^ACTIVE_DELIVERIES: You have active deliveries/.test(e ?? ""), e);
ok("the refusal changed nothing: still online, the offer still open, the web request still pending", (await one(`select is_online o from delivery_partners where id = $1`, [R1])).o === true && (await offer(RIDER1, o2)).status === "offered" && (await req(webR1.id)).status === "pending");
await deliver(RIDER1, o1, a1);
ok("(setup) the delivery is done and the rider holds cash", (await one(`select status::text s from delivery_assignments where id = $1`, [a1])).s === "delivered");
await as(RIDER1);
const notifBefore = (await one(`select count(*)::int c from notifications where type = 'rider_deletion' and user_id = $1`, [ADMIN])).c;
const asked = await fnv(`public.rider_request_account_deletion('Moving away')`);
const appR1 = await openFor(R1);
ok("signed in, the rider confirms the pending web request as theirs: verified by the session", asked.ok === true && asked.already === false && appR1.id === webR1.id && appR1.status === "verified" && appR1.verified_via === "app_session" && appR1.verified_by === null && appR1.reason === "Moving away");
ok("the rider is set offline and the open offer is closed", (await one(`select is_online o from delivery_partners where id = $1`, [R1])).o === false && (await offer(RIDER1, o2)).status === "expired");
ok("admins are told once", (await one(`select count(*)::int c from notifications where type = 'rider_deletion' and user_id = $1`, [ADMIN])).c === notifBefore + 1);
await as(RIDER1);
const again = await fnv(`public.rider_request_account_deletion(null)`);
ok("asking again answers the same request, nothing new", again.already === true && again.id === appR1.id && (await one(`select count(*)::int c from rider_deletion_requests where partner_id = $1`, [R1])).c === 1
  && (await one(`select count(*)::int c from notifications where type = 'rider_deletion' and user_id = $1`, [ADMIN])).c === notifBefore + 1);
await as(RIDER1); await q(`select public.rider_cancel_account_deletion()`);
const fresh = await fnv(`public.rider_request_account_deletion('  ')`);
const appReq = await req(fresh.id);
ok("with nothing open, a request from the app is born verified (source app, no reason kept when blank)", fresh.already === false && appReq.source === "app" && appReq.status === "verified" && appReq.verified_via === "app_session" && appReq.matched_by === "session" && appReq.reason === null && appReq.partner_id === R1);
ok("both steps are audited", (await one(`select count(*)::int c from audit_logs where entity_id = $1 and action in ('rider.deletion_requested','rider.deletion_verified')`, [fresh.id])).c === 2);

console.log("\nBlockers");
list = await adminList("open");
let rowR1 = list.requests.find((x) => x.id === fresh.id);
const codes = (row) => row.plan.blockers.map((b) => b.code).sort().join();
ok("cash still to hand over and unpaid earnings are listed for staff before they try", /cash_due/.test(codes(rowR1)) && /unpaid_earnings/.test(codes(rowR1)), codes(rowR1));
const authBefore = JSON.stringify(await one(`select * from auth.users where id = $1`, [RIDER1]));
e = await err(`select public.admin_execute_rider_deletion($1::uuid)`, [fresh.id]);
ok("the deletion is refused and says why", /^RIDER_DELETE_BLOCKED:/.test(e ?? "") && /handed over/.test(e) && /not paid out/.test(e), e);
ok("and nothing was touched", JSON.stringify(await one(`select * from auth.users where id = $1`, [RIDER1])) === authBefore && (await req(fresh.id)).status === "verified" && (await one(`select deleted_at d from delivery_partners where id = $1`, [R1])).d === null);
// the rider keeps working while the request waits: an active delivery blocks too
await goOnline(RIDER1);
const a2 = await accept(RIDER1, o2).catch(() => null) ?? (await (async () => { await as(ADMIN); await q(`select public.dispatch_pending()`); return accept(RIDER1, o2); })());
rowR1 = (await adminList("open")).requests.find((x) => x.id === fresh.id);
ok("an active delivery is a blocker", /active_delivery/.test(codes(rowR1)), codes(rowR1));
await as(ADMIN);
const started0 = await fnv(`public.admin_start_rider_deletion($1::uuid)`, [fresh.id]);
ok("Start moves verified to processing and leaves a rider with a delivery in hand online", started0.status === "processing" && (await req(fresh.id)).started_by === ADMIN && (await one(`select is_online o from delivery_partners where id = $1`, [R1])).o === true);
ok("starting twice answers already", (await fnv(`public.admin_start_rider_deletion($1::uuid)`, [fresh.id])).already === true);
await deliver(RIDER1, o2, a2);
await as(RIDER1); await q(`select public.rider_set_online(false)`);
// settle: hand over the cash, pay out the earnings
await as(ADMIN);
const due = Number((await one(`select (public._rider_cash($1) ->> 'due')::numeric d`, [R1])).d);
ok("(setup) cash is due from two cash deliveries", due > 0);
await q(`select public.admin_record_cash_remittance($1::uuid, $2::numeric, 'CASH-0084', 'Handed over at the shop')`, [R1, due]);
const payout = await fnv(`public.admin_create_rider_payout($1::uuid, 'Final payout')`, [R1]);
rowR1 = (await adminList("open")).requests.find((x) => x.id === fresh.id);
ok("an open payout is a blocker, the cash is not any more", codes(rowR1) === "payout_processing", codes(rowR1));
ok("still refused while the payout is open", /RIDER_DELETE_BLOCKED/.test((await err(`select public.admin_execute_rider_deletion($1::uuid)`, [fresh.id])) ?? ""));
await q(`select public.admin_settle_rider_payout($1::uuid, 'paid', 'UTR0084')`, [payout.id ?? payout.payout_id]);
rowR1 = (await adminList("open")).requests.find((x) => x.id === fresh.id);
ok("with cash handed over and earnings paid there is no blocker", rowR1.plan.blockers.length === 0, JSON.stringify(rowR1.plan.blockers));

console.log("\nThe deletion");
// what the account holds before: sign-in parts, personal fields, devices, messages, GPS, an application, audit rows
await sys(`update auth.users set last_sign_in_at = now() where id = $1`, [RIDER1]);
await sys(`update auth.users set encrypted_password = 'hash', raw_user_meta_data = '{"full_name":"Suresh Kumar","phone":"9001100001"}'::jsonb, recovery_token = 'tok' where id = $1`, [RIDER1]);
await sys(`insert into auth.identities (user_id, provider, provider_id, identity_data) values ($1::uuid, 'email', $2::text, '{"email":"rider@mertadeal.in"}'::jsonb)`, [RIDER1, RIDER1]);
const sess = (await sys(`insert into auth.sessions (user_id) values ($1) returning id`, [RIDER1]))[0].id;
await sys(`insert into auth.refresh_tokens (token, user_id, session_id) values ('t1', $1::text, $2::uuid), ('t2', $1::text, null)`, [RIDER1, sess]);
await sys(`insert into auth.sessions (user_id) values ($1)`, [TWIN]);
await as(ADMIN);
await q(`update delivery_partners set vehicle_number = 'RJ21AB1234', license_number = 'RJ21 20230001234', aadhaar_last4 = '4321', emergency_contact = '9829012345' where id = $1`, [R1]);
await sys(`update profiles set avatar_url = $2, preferences = '{"language":"hi"}'::jsonb where id = $1`, [RIDER1, `https://example.supabase.co/storage/v1/object/public/avatars/${RIDER1}/face.jpg`]);
await sys(`insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example/r1', 'k', 'a')`, [RIDER1]);
await sys(`insert into addresses (user_id, full_name, phone, house, street, area, pincode) values ($1, 'Suresh Kumar', $2, '7', 'Station Road', 'Gandhi Chowk', '341510')`, [RIDER1, P1]);
await sys(`insert into delivery_locations (assignment_id, rider_id, lat, lng) values ($1, $2, 26.648, 74.032), ($1, $2, 26.649, 74.033), ($3, $2, 26.65, 74.034)`, [a1, R1, a2]);
await sys(`update delivery_partners set current_lat = 26.65, current_lng = 74.034, last_location_at = now() where id = $1`, [R1]);
await sys(`insert into rider_applications (full_name, phone, email, vehicle_type, license_number, status, created_user_id) values ('Suresh Kumar', $1, 'suresh-apply@example.com', 'bike', 'RJ21 20230001234', 'created', $2)`, [P1, RIDER1]);
await sys(`update settings set value = to_jsonb(array[$1::text, $2::text]) where key = 'dispatch_preferred_riders'`, [R1, R2]);
await sys(`insert into reviews (user_id, order_id, target, rider_id, rating, comment, status) values ($1, $2, 'delivery', $3, 5, 'Quick and polite', 'approved')`, [CUST, o1, R1]);
ok("(setup) the audit trail holds the licence number before the deletion", (await one(`select count(*)::int c from audit_logs where entity = 'delivery_partners' and entity_id = $1 and (after_data ? 'license_number' or before_data ? 'license_number')`, [R1])).c > 0);
ok("(setup) the rider has notifications of their own", (await one(`select count(*)::int c from notifications where user_id = $1`, [RIDER1])).c > 0);
const keepCounts = async () => one(`select
  (select count(*)::int from delivery_assignments where rider_id = $1) assignments, (select count(*)::int from delivery_assignments where rider_id = $1 and status = 'delivered') delivered,
  (select count(*)::int from rider_earnings where rider_id = $1) earnings, (select coalesce(sum(amount), 0)::text from rider_earnings where rider_id = $1) earned,
  (select count(*)::int from rider_payouts where rider_id = $1) payouts, (select count(*)::int from rider_cash_remittances where rider_id = $1) remittances,
  (select count(*)::int from cod_collections where rider_id = $1) cash, (select count(*)::int from reviews where rider_id = $1) ratings,
  (select count(*)::int from delivery_otp_events e join delivery_assignments a on a.id = e.assignment_id where a.rider_id = $1) otp_events,
  (select count(*)::int from order_status_history where actor_id = $2) history, (select count(*)::int from audit_logs where entity = 'delivery_partners' and entity_id = $1::text) audits`, [R1, RIDER1]);
const before = await keepCounts();
ok("(setup) there is real history to keep", before.assignments >= 2 && before.delivered >= 2 && before.earnings >= 2 && before.payouts === 1 && before.remittances >= 1 && before.cash >= 2 && before.ratings >= 1, JSON.stringify(before));
const ordersBefore = JSON.stringify(await q(`select id, status, payment_status, total, delivered_at from orders where id in ($1, $2) order by id`, [o1, o2]));
const stamps = async () => JSON.stringify(await q(`select id, status, offered_at, responded_at, picked_up_at, delivered_at, earning, cod_amount from delivery_assignments where rider_id = $1 order by id`, [R1]));
const stampsBefore = await stamps();

await as(ADMIN);
const done = await fnv(`public.admin_execute_rider_deletion($1::uuid)`, [fresh.id]);
ok("the deletion runs and says how: erased in place", done.ok === true && done.already === false && done.mode === "erased", JSON.stringify(done).slice(0, 300));
await as(null, "service_role");
const au = await one(`select * from auth.users where id = $1`, [RIDER1]);
ok("the sign-in row stays (records hang on it) but nothing of the person is left on it", au && /^deleted-rider-[0-9a-f]{12}@deleted\.invalid$/.test(au.email) && au.phone === null && au.encrypted_password === "" && au.recovery_token === "" && JSON.stringify(au.raw_user_meta_data) === "{}", JSON.stringify(au));
ok("the last sign-in time is gone, and a generated column of the real auth table did not stop the erase", au.last_sign_in_at === null && "confirmed_at" in au);
ok("the sign-in is banned", au.banned_until && new Date(au.banned_until).getTime() > Date.now() + 50 * 365 * 86400e3);
ok("identities, sessions and refresh tokens are gone", (await one(`select (select count(*)::int from auth.identities where user_id = $1) i, (select count(*)::int from auth.sessions where user_id = $1) s, (select count(*)::int from auth.refresh_tokens where user_id = $2::text) t`, [RIDER1, RIDER1])).i === 0
  && (await one(`select count(*)::int c from auth.sessions where user_id = $1`, [RIDER1])).c === 0 && (await one(`select count(*)::int c from auth.refresh_tokens where user_id = $1`, [RIDER1])).c === 0);
ok("nobody can find the account by its old email or mobile", (await one(`select count(*)::int c from auth.users where lower(email) = lower($1)`, [E1])).c === 0 && (await one(`select count(*)::int c from profiles where phone = $1 and id = $2`, [P1, RIDER1])).c === 0);
const pf = await one(`select * from profiles where id = $1`, [RIDER1]);
ok("the profile is an anonymous shell", /^Deleted rider [0-9A-F]{8}$/.test(pf.full_name) && pf.phone === null && pf.email === null && pf.avatar_url === null && pf.is_active === false && JSON.stringify(pf.preferences) === "{}", JSON.stringify(pf));
const dpr = await one(`select * from delivery_partners where id = $1`, [R1]);
ok("the partner row keeps no personal field", dpr.vehicle_number === null && dpr.license_number === null && dpr.aadhaar_last4 === null && dpr.emergency_contact === null && dpr.current_lat === null && dpr.current_lng === null && dpr.last_location_at === null);
ok("and can take no offers: suspended, offline, marked deleted", dpr.status === "suspended" && dpr.is_online === false && dpr.deleted_at !== null);
ok("the GPS trail is gone", (await one(`select count(*)::int c from delivery_locations where rider_id = $1`, [R1])).c === 0 && done.summary.deleted.gps_points === 3);
ok("push subscriptions, notifications and saved addresses are gone", (await one(`select (select count(*)::int from push_subscriptions where user_id = $1) + (select count(*)::int from notifications where user_id = $1) + (select count(*)::int from addresses where user_id = $1) c`, [RIDER1])).c === 0);
ok("staff alerts that carried the rider or the request are gone", (await one(`select count(*)::int c from notifications where data ->> 'rider_id' = $1 or data ->> 'request_id' = $2`, [R1, fresh.id])).c === 0);
ok("the application the person sent in is gone", (await one(`select count(*)::int c from rider_applications where created_user_id = $1 or phone = $2`, [RIDER1, P1])).c === 0 && done.summary.deleted.applications === 1);
const prefAfter = (await one(`select value from settings where key = 'dispatch_preferred_riders'`)).value;
ok("the rider is out of the preferred list, the other rider stays", JSON.stringify(prefAfter) === JSON.stringify([R2]));
const after = await keepCounts();
ok("deliveries, earnings, payouts, cash hand-overs, cash collections, ratings, OTP events, order history: all counts unchanged", JSON.stringify({ ...after, audits: 0 }) === JSON.stringify({ ...before, audits: 0 }), `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
ok("no audit row was deleted", after.audits >= before.audits);
ok("delivery timestamps and amounts are untouched", (await stamps()) === stampsBefore);
ok("the orders are untouched", JSON.stringify(await q(`select id, status, payment_status, total, delivered_at from orders where id in ($1, $2) order by id`, [o1, o2])) === ordersBefore);
ok("the summary lists what was kept and why", done.summary.kept.assignments === before.assignments && done.summary.kept.earnings === before.earnings && done.summary.kept.payouts === 1 && /accounting/.test(done.summary.kept_why.earnings) && /customer/.test(done.summary.kept_why.delivery_photos));
ok("the customer's rating stays and now points at a nameless rider", (await one(`select p.full_name n from reviews r join delivery_partners d on d.id = r.rider_id join profiles p on p.id = d.user_id where r.rider_id = $1`, [R1])).n === pf.full_name);
const audits = JSON.stringify(await q(`select before_data, after_data from audit_logs where (entity = 'delivery_partners' and entity_id = $1) or action like 'rider.deletion%'`, [R1]));
ok("no licence, Aadhaar, vehicle or emergency number is left in the audit trail", !/RJ21 20230001234|RJ21AB1234|9829012345|"aadhaar_last4"|"license_number"/.test(audits), audits.slice(0, 400));
ok("the deletion itself is audited, with counts only", (await one(`select after_data from audit_logs where action = 'rider.deletion_completed' and entity_id = $1`, [R1])).after_data.mode === "erased");
const doneRow = await req(fresh.id);
ok("the request is completed and keeps no typed name, contact or reason", doneRow.status === "completed" && doneRow.processed_by === ADMIN && doneRow.contact === null && doneRow.reason === null && doneRow.name === pf.full_name);
ok("earlier requests about the same rider lost their typed details too", (await q(`select name, contact, reason from rider_deletion_requests where partner_id = $1`, [R1])).every((x) => x.contact === null && x.reason === null && x.name === pf.full_name));
ok("the photo's storage path is returned for the caller to remove", done.files.length === 1 && done.files[0].bucket === "avatars" && done.files[0].path === `${RIDER1}/face.jpg` && done.summary.files.left.length === 1 && done.summary.files.removed.length === 0);

console.log("\nAfter the deletion");
await as(ADMIN);
const rep = await fnv(`public.admin_execute_rider_deletion($1::uuid)`, [fresh.id]);
ok("a repeat answers already and changes nothing", rep.already === true && rep.mode === "erased" && rep.files.length === 1 && (await one(`select count(*)::int c from audit_logs where action = 'rider.deletion_completed'`)).c === 1);
const rec = await fnv(`public.admin_record_rider_deletion_files($1::uuid, $2::jsonb, '[]'::jsonb)`, [fresh.id, JSON.stringify(done.files)]);
ok("the removed files are recorded on the request", rec.removed === 1 && rec.left === 0 && (await req(fresh.id)).summary.files.left.length === 0 && (await req(fresh.id)).summary.files.removed.length === 1);
ok("staff cannot bring the account back", /RIDER_DELETED/.test((await err(`update delivery_partners set status = 'active' where id = $1`, [R1])) ?? "") && /RIDER_DELETED/.test((await err(`update delivery_partners set is_online = true where id = $1`, [R1])) ?? "")
  && /RIDER_DELETED/.test((await err(`update delivery_partners set license_number = 'X' where id = $1`, [R1])) ?? ""));
await q(`update profiles set full_name = 'Suresh Kumar', phone = $2, is_active = true where id = $1`, [RIDER1, P1]);
ok("a write to the profile keeps the erased values", (await one(`select full_name n, phone p, is_active a from profiles where id = $1`, [RIDER1])).n === pf.full_name && (await one(`select phone p, is_active a from profiles where id = $1`, [RIDER1])).p === null && (await one(`select is_active a from profiles where id = $1`, [RIDER1])).a === false);
ok("a rating that arrives later can still update the counters", (await err(`update delivery_partners set rating_count = rating_count + 1, rating_avg = 5 where id = $1`, [R1])) === null);
ok("a new request cannot be matched to the deleted rider", /RIDER_DELETED/.test((await (async () => { await as(null); await q(`select public.submit_rider_deletion_request('Someone', '9876533333', null)`); await as(ADMIN); const x = await one(`select id from rider_deletion_requests where contact = '9876533333'`); return err(`select public.admin_match_rider_deletion($1::uuid, $2::uuid)`, [x.id, R1]); })()) ?? ""));
await as(RIDER1);   // an access token issued before the deletion could still be presented for a short while
ok("the old session cannot go online", /RIDER_NOT_ACTIVE/.test((await err(`select public.rider_set_online(true)`)) ?? ""));
ok("nor ask for a deletion again", /RIDER_DELETED/.test((await err(`select public.rider_request_account_deletion(null)`)) ?? ""));
// dispatch: rider 2 online, the deleted rider gets nothing
await sys(`update settings set value = '[]'::jsonb where key = 'dispatch_preferred_riders'`);
await goOnline(RIDER2);
const o3 = await packed();
await as(ADMIN); await q(`select public.auto_dispatch($1::uuid)`, [o3]);
ok("auto_dispatch offers a packed order to the rider who is left, never to the deleted one", (await offer(RIDER2, o3))?.status === "offered" && (await offer(RIDER1, o3)) === undefined);
ok("staff cannot hand an order to the deleted rider", (await err(`select public.admin_assign_rider($1::uuid, $2::uuid)`, [o3, R1])) !== null && (await offer(RIDER1, o3)) === undefined);
await as(null);
const reuse = await fnv(`public.submit_rider_deletion_request('Suresh Kumar', $1, null)`, [P1]);
await as(null, "service_role");
ok("the old mobile on the public form gets the same neutral answer and matches no rider any more", JSON.stringify(reuse) === '{"ok":true}' && (await one(`select partner_id p from rider_deletion_requests where contact = $1 and status = 'pending'`, [P1])).p === null);
const twinAfter = JSON.stringify([await one(`select * from auth.users where id = $1`, [TWIN]), await one(`select * from profiles where id = $1`, [TWIN]), await q(`select * from addresses where user_id = $1`, [TWIN])]);
ok("the twin shopping account (same mobile, its own sign-in) is untouched", twinAfter === twinBefore && (await one(`select count(*)::int c from auth.sessions where user_id = $1`, [TWIN])).c === 1);
ok("the other riders are untouched", (await one(`select email from auth.users where id = $1`, [RIDER2])).email === "rider2@mertadeal.in" && (await one(`select status::text s, deleted_at d from delivery_partners where id = $1`, [R2])).d === null
  && (await one(`select email from auth.users where id = $1`, [NEW_RIDER])).email === "new-rider-0084@example.com");

console.log("\nGuards on the deletion itself");
// a rider record on an admin sign-in (the owner rides with theirs) is never erased
await sys(`insert into public.delivery_partners (user_id, status) values ($1, 'active') on conflict (user_id) do nothing`, [ADMIN]);
await as(ADMIN);
const mineAdmin = await fnv(`public.rider_request_account_deletion('testing')`);
ok("a rider record on an admin sign-in is refused, and the admin still exists", /staff \(admin\) sign-in/.test((await err(`select public.admin_execute_rider_deletion($1::uuid)`, [mineAdmin.id])) ?? "") && (await one(`select role::text r, is_active a from profiles where id = $1`, [ADMIN])).r !== "rider"
  && (await one(`select email from auth.users where id = $1`, [ADMIN])).email !== null);
await q(`select public.rider_cancel_account_deletion()`);
// a missing sign-in row stops everything
await sys(`update profiles set phone = '9812300001' where id = $1`, [NEW_RIDER]);
await as(NEW_RIDER); const r3req = await fnv(`public.rider_request_account_deletion(null)`);
await sys(`alter table auth.users rename to users_hidden`);
await as(ADMIN);
e = await err(`select public.admin_execute_rider_deletion($1::uuid)`, [r3req.id]);
await sys(`alter table auth.users_hidden rename to users`);
ok("if the sign-in cannot be erased, nothing at all is deleted", e !== null && (await one(`select deleted_at d from delivery_partners where id = $1`, [R3])).d === null && (await one(`select full_name n from profiles where id = $1`, [NEW_RIDER])).n === "Typed Wrong" && (await req(r3req.id)).status === "verified", e);
// A rider record on a shopping account is never erased: that would delete the shopping account.
await sys(`update profiles set role = 'customer' where id = $1`, [NEW_RIDER]);
await as(ADMIN);
e = await err(`select public.admin_execute_rider_deletion($1::uuid)`, [r3req.id]);
ok("a never-approved rider record on a shopping account is refused, nothing deleted", /never approved/.test(e ?? "") && (await one(`select deleted_at d from delivery_partners where id = $1`, [R3])).d === null
  && (await one(`select email from auth.users where id = $1`, [NEW_RIDER])).email === "new-rider-0084@example.com" && (await req(r3req.id)).status === "verified", e);
await sys(`update profiles set role = 'rider' where id = $1`, [NEW_RIDER]);
await sys(`update auth.users set phone = '919812300001', phone_confirmed_at = now() where id = $1`, [NEW_RIDER]);
await as(ADMIN);
e = await err(`select public.admin_execute_rider_deletion($1::uuid)`, [r3req.id]);
ok("a rider who signs in with mobile + OTP (their shopping sign-in) is refused, nothing deleted", /mobile number and OTP/.test(e ?? "") && (await one(`select deleted_at d from delivery_partners where id = $1`, [R3])).d === null
  && (await one(`select phone from auth.users where id = $1`, [NEW_RIDER])).phone === "919812300001" && (await one(`select full_name n from profiles where id = $1`, [NEW_RIDER])).n === "Typed Wrong", e);
await sys(`update auth.users set phone = null, phone_confirmed_at = null where id = $1`, [NEW_RIDER]);
await as(ADMIN);
const done3 = await fnv(`public.admin_execute_rider_deletion($1::uuid)`, [r3req.id]);
ok("a rider with no deliveries at all is erased the same way (verified straight to completed)", done3.mode === "erased" && done3.summary.kept.assignments === 0 && (await one(`select deleted_at d from delivery_partners where id = $1`, [R3])).d !== null && /deleted\.invalid$/.test((await one(`select email from auth.users where id = $1`, [NEW_RIDER])).email));
const finalList = await adminList();
ok("the staff list counts every status", finalList.counts.completed === 2 && finalList.counts.rejected >= 1 && finalList.counts.cancelled >= 2 && finalList.requests.find((x) => x.id === fresh.id).partner.deleted === true && finalList.requests.find((x) => x.id === fresh.id).plan === null, JSON.stringify(finalList.counts));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
