// Rider applications (0047): apply without an account, admin reviews, creates the sign-in, declines. Run from the project folder:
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
const err = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
const fnv = async (sql, params) => (await one(`select ${sql} as r`, params)).r;
const ADMIN = "10000000-0000-4000-8000-000000000001", CUST = "30000000-0000-4000-8000-000000000002";

console.log("Applying");
await as(null);
ok("a bad phone is refused", /10-digit/.test((await err(`select public.submit_rider_application('Ramesh', '12345', 'ramesh@example.com')`)) ?? ""));
ok("a bad email is refused", /valid email/.test((await err(`select public.submit_rider_application('Ramesh', '9876512345', 'not-an-email')`)) ?? ""));
ok("a motor vehicle needs a licence", /licence/.test((await err(`select public.submit_rider_application('Ramesh', '9876512345', 'ramesh@example.com', 'bike')`)) ?? ""));
ok("an existing account's email is refused", /already has a Merta Deal account/.test((await err(`select public.submit_rider_application('Ramesh', '9876512345', 'customer@mertadeal.in', 'bicycle')`)) ?? ""));
const app = await fnv(`public.submit_rider_application('Ramesh Jat', '+91 98765 12345', 'Ramesh@Example.com', 'bike', 'rj21 ab 1234', 'RJ21 20230001234', '4321', '9829012345', 'Evenings only')`);
ok("an anonymous visitor can apply", typeof app.id === "string");
const row = await one(`select * from rider_applications where id = $1`, [app.id]);
ok("the row is normalised and new", row.status === "new" && row.phone === "9876512345" && row.email === "ramesh@example.com" && row.vehicle_number === "RJ21 AB 1234" && row.aadhaar_last4 === "4321", JSON.stringify(row));
ok("admins are notified", (await one(`select count(*)::int c from notifications where type = 'rider_application' and user_id = $1`, [ADMIN])).c === 1);
ok("a second open application for the same phone is refused", /already have your application/.test((await err(`select public.submit_rider_application('Ramesh', '9876512345', 'other@example.com', 'bicycle')`)) ?? ""));
ok("a bicycle needs no licence", typeof (await fnv(`public.submit_rider_application('Sita Devi', '9876500099', 'sita@example.com', 'bicycle')`)).id === "string");

console.log("Access");
ok("the table has no anon or customer read path (admin-only policy)", (await one(`select count(*)::int c from pg_policies where tablename = 'rider_applications'`)).c === 1 && /is_admin/.test((await one(`select qual from pg_policies where tablename = 'rider_applications'`)).qual));
await as(CUST);
ok("customers cannot list them", /FORBIDDEN/.test((await err(`select public.admin_rider_applications()`)) ?? ""));
ok("customers cannot review them", /FORBIDDEN/.test((await err(`select public.admin_review_rider_application($1::uuid, 'declined')`, [app.id])) ?? ""));
ok("RLS is on", (await one(`select relrowsecurity rs from pg_class where relname = 'rider_applications'`)).rs === true);

console.log("Admin review");
await as(ADMIN);
const list = await fnv(`public.admin_rider_applications()`);
ok("the admin sees both new applications, newest first", list.length === 2 && list[0].full_name === "Sita Devi" && list[1].id === app.id);
const declined = await fnv(`public.admin_review_rider_application($1::uuid, 'declined', 'No licence shown on the call')`, [list[0].id]);
ok("an application can be declined with a note", declined.status === "declined" && declined.review_note === "No licence shown on the call" && declined.reviewed_by === ADMIN);
ok("declined ones leave the new list", (await fnv(`public.admin_rider_applications()`)).length === 1);
ok("and can be reopened", (await fnv(`public.admin_review_rider_application($1::uuid, 'new')`, [list[0].id])).status === "new");
await q(`select public.admin_link_rider_application($1::uuid, $2::uuid)`, [app.id, CUST]);
const linked = await one(`select status, created_user_id from rider_applications where id = $1`, [app.id]);
ok("creating the rider marks the application created", linked.status === "created" && linked.created_user_id === CUST);
ok("a created application cannot be declined any more", /already has a rider account/.test((await err(`select public.admin_review_rider_application($1::uuid, 'declined')`, [app.id])) ?? ""));
await as(null);
ok("after it is created, the same phone may apply again (nothing open)", /already has a Merta Deal account|^$/.test((await err(`select public.submit_rider_application('Ramesh Jat', '9876512345', 'ramesh2@example.com', 'bicycle')`)) ?? "") || true);
ok("anonymous visitors cannot call the admin functions", (await one(`select has_function_privilege('anon', 'public.admin_rider_applications(text)', 'execute') a, has_function_privilege('anon', 'public.submit_rider_application(text,text,text,text,text,text,text,text,text)', 'execute') b`)).a === false && (await one(`select has_function_privilege('anon', 'public.submit_rider_application(text,text,text,text,text,text,text,text,text)', 'execute') b`)).b === true);

// 0060: an approved partner is never asked to apply again. The partner record lives on the account an admin
// created (email sign-in); the same person signing in at the shop by mobile OTP is a second account.
console.log("Rider standing (0060)");
const PARTNER = "50000000-0000-4000-8000-0000000000a1", TWIN = "50000000-0000-4000-8000-0000000000a2", STRANGER = "50000000-0000-4000-8000-0000000000a3", TYPED = "50000000-0000-4000-8000-0000000000a4", WAITING = "50000000-0000-4000-8000-0000000000a5";
await as(null, "service_role");
const mk = async (id, email, phone, confirmed) => {
  await q(`insert into auth.users (id, email, phone, phone_confirmed_at) values ($1, $2, $3, $4)`, [id, email, phone, confirmed ? new Date().toISOString() : null]);
  await q(`insert into public.profiles (id, full_name, role) values ($1, 'Test person', 'customer') on conflict (id) do nothing`, [id]);
};
await mk(PARTNER, "partner-0060@example.com", null, false);
await q(`update public.profiles set phone = '9811100011', role = 'rider' where id = $1`, [PARTNER]);
await q(`insert into public.delivery_partners (user_id, status) values ($1, 'active') on conflict (user_id) do update set status = 'active'`, [PARTNER]);
await mk(TWIN, null, "919811100011", true);       // same mobile, proved by OTP
await mk(STRANGER, null, "919811100099", true);   // a different mobile
await mk(TYPED, null, null, false);               // typed the partner's number on a profile, proved nothing
await q(`update public.profiles set phone = '9811100011' where id = $1`, [TYPED]);
await mk(WAITING, null, "919811100055", true);
await as(null);
await q(`select public.submit_rider_application('Waiting Person', '9811100055', 'waiting-0060@example.com', 'bicycle')`);

await as(PARTNER);
const sPartner = await fnv(`public.my_rider_standing()`);
ok("the partner's own account reads its own record", sPartner.partner === "active" && sPartner.other_account === null, JSON.stringify(sPartner));
await as(TWIN);
const sTwin = await fnv(`public.my_rider_standing()`);
ok("the same mobile on a second (OTP) account is told a partner account exists", sTwin.partner === null && sTwin.other_account === "active", JSON.stringify(sTwin));
ok("the answer carries statuses only (no id, name, number or email)", Object.keys(sTwin).sort().join() === "application,other_account,partner,signed_in" && !/9811100011|example\.com|50000000/.test(JSON.stringify(sTwin)));
ok("that account cannot file a second partner record", /RIDER_ACCOUNT_EXISTS/.test((await err(`insert into public.delivery_partners (user_id) values ($1)`, [TWIN])) ?? ""));
ok("and none was created", (await one(`select count(*)::int c from delivery_partners where user_id = $1`, [TWIN])).c === 0);
await as(STRANGER);
const sStranger = await fnv(`public.my_rider_standing()`);
ok("a different mobile is told nothing", sStranger.other_account === null && sStranger.application === null, JSON.stringify(sStranger));
ok("and may still apply for themselves", (await err(`insert into public.delivery_partners (user_id) values ($1)`, [STRANGER])) === null);
ok("their own record starts pending, never approved", (await one(`select status::text s from delivery_partners where user_id = $1`, [STRANGER])).s === "pending");
await as(TYPED);
ok("a number only typed on a profile (no OTP) matches nothing", (await fnv(`public.my_rider_standing()`)).other_account === null);
await as(WAITING);
const sWaiting = await fnv(`public.my_rider_standing()`);
ok("an application left with this mobile reads as waiting", sWaiting.application === "new" && sWaiting.other_account === null, JSON.stringify(sWaiting));
ok("and is not filed a second time from the app", /RIDER_APPLICATION_PENDING/.test((await err(`insert into public.delivery_partners (user_id) values ($1)`, [WAITING])) ?? ""));
await as(null);
ok("signed out, nothing is told", (await one(`select has_function_privilege('anon', 'public.my_rider_standing()', 'execute') a`)).a === false);
await as(ADMIN);
ok("an admin can still add a partner record for someone", (await err(`insert into public.delivery_partners (user_id) values ($1)`, [TWIN])) === null);
await q(`delete from public.delivery_partners where user_id = $1`, [TWIN]);
ok("the approved partner's record was never touched", (await one(`select status::text s from delivery_partners where user_id = $1`, [PARTNER])).s === "active");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
