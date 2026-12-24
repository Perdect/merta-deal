// Photo proof of delivery (0074): the rider's photo is recorded only for a delivery they hold, from a file
// that is really in the private bucket; a required photo gates completion without using a code try; staff can
// waive one delivery with a reason; nothing is replaced after completion; who may read. Loads every migration
// + seed into PGlite, then 0074 a second time. Run from the project folder:
//   node scripts/test-delivery-proof.mjs "$PWD"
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
// A stand-in for Supabase Storage's table (the local shim has no storage schema): what the attach function reads.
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
const put = async (name, owner, mime = "image/jpeg", size = 240000) => { await as(null); await q(`insert into storage.objects (bucket_id, name, owner_id, metadata) values ('delivery-proofs', $1, $2, $3::jsonb)`, [name, owner, JSON.stringify({ mimetype: mime, size })]); };
const attach = async (a, path, rider = RIDER1) => { await as(rider); return err(`select public.rider_attach_delivery_proof($1::uuid, $2)`, [a, path]); };
const tries = async (o) => (await one(`select otp_attempts n from order_secrets where order_id = $1`, [o])).n;

console.log("Not required (the setting as inserted)");
ok("the setting is inserted switched off", (await one(`select value from settings where key = 'delivery_photo_required'`)).value === false);
const A = await atTheDoor();
const codeA = await code(A.o);
ok("the customer's code is six digits and is not in anything the rider reads",
  /^\d{6}$/.test(codeA) && !JSON.stringify([await (async () => { await as(RIDER1); return fnv(`public.rider_delivery_proof_state($1::uuid)`, [A.a]); })(), await (async () => { await as(RIDER1); return fnv(`public.rider_delivery_otp_state($1::uuid)`, [A.a]); })()]).includes(codeA));
await as(RIDER1);
const stA = await fnv(`public.rider_delivery_proof_state($1::uuid)`, [A.a]);
ok("the rider is told a photo is optional and where it goes", stA.required === false && stA.done === false && stA.path_prefix === `${A.o}/${A.a}/` && stA.photos_left === 5, JSON.stringify(stA));
ok("with the setting off, the right code completes the delivery as before", (await verify(A.a, codeA)).status === "delivered");

console.log("Required");
await as(null); await q(`update settings set value = 'true'::jsonb where key = 'delivery_photo_required'`);
const B = await atTheDoor();
const codeB = await code(B.o);
const noPhoto = await verify(B.a, codeB);
ok("without a photo even the right code does not complete it", noPhoto.ok === false && noPhoto.code === "PROOF_REQUIRED" && noPhoto.needs_proof === true && (await one(`select status from orders where id = $1`, [B.o])).status === "out_for_delivery", JSON.stringify(noPhoto));
ok("and a wrong code there uses none of the customer's tries", (await verify(B.a, "000000")).code === "PROOF_REQUIRED" && (await tries(B.o)) === 0);
ok("the completion function behind the gate cannot be called by a signed-in user", /permission denied/.test((await asRole("authenticated", RIDER1, `select public._verify_delivery_otp_core($1::uuid, $2, true, false)`, [B.a, codeB])).error ?? ""));

const pathB = `${B.o}/${B.a}/proofphoto0001.jpg`;
ok("a photo that never reached storage is not recorded", /PROOF_NOT_UPLOADED/.test(await attach(B.a, pathB) ?? ""));
await put(pathB, RIDER1);
ok("another rider cannot attach a photo to this delivery", /FORBIDDEN/.test(await attach(B.a, pathB, RIDER2) ?? ""));
ok("a customer cannot attach one", /NOT_A_RIDER/.test(await attach(B.a, pathB, CUST) ?? ""));
const C = await atTheDoor(RIDER2);
ok("a rider cannot point their delivery at another delivery's photo", /PROOF_PATH_INVALID/.test(await attach(C.a, pathB, RIDER2) ?? ""));
await put(`${B.o}/${B.a}/notapicture01.jpg`, RIDER1, "application/pdf");
ok("a file that is not a picture is refused", /PROOF_TYPE/.test(await attach(B.a, `${B.o}/${B.a}/notapicture01.jpg`) ?? ""));
await put(`${B.o}/${B.a}/toolargephoto.jpg`, RIDER1, "image/jpeg", 6000000);
ok("a file over 5 MB is refused", /PROOF_TOO_LARGE/.test(await attach(B.a, `${B.o}/${B.a}/toolargephoto.jpg`) ?? ""));
await put(`${B.o}/${B.a}/someoneelse01.jpg`, RIDER2);
ok("a file uploaded by someone else is refused", /FORBIDDEN/.test(await attach(B.a, `${B.o}/${B.a}/someoneelse01.jpg`) ?? ""));
ok("a path outside the delivery's folder is refused", /PROOF_PATH_INVALID/.test(await attach(B.a, `${B.o}/../x/proofphoto0001.jpg`) ?? ""));

ok("the rider's own photo is recorded", (await attach(B.a, pathB)) === null);
const rowB = await one(`select kind, order_id, assignment_id, storage_path, mime_type, size_bytes, created_by, created_at, superseded_at from delivery_proofs where storage_path = $1`, [pathB]);
ok("with its order, delivery, uploader and upload time", rowB.kind === "photo" && rowB.order_id === B.o && rowB.assignment_id === B.a && rowB.created_by === RIDER1 && rowB.created_at != null && rowB.superseded_at == null && rowB.size_bytes === 240000);
ok("recording the same photo again changes nothing (a retry)", (await attach(B.a, pathB)) === null && (await one(`select count(*)::int n from delivery_proofs where assignment_id = $1`, [B.a])).n === 1);
ok("it is on the audit trail, with no code in it", (await one(`select count(*)::int n from audit_logs where action = 'delivery.proof_attached' and entity_id = $1 and after_data::text not like '%' || $2 || '%'`, [B.o, codeB])).n === 1);
await as(RIDER1);
ok("the rider now sees the photo as done", (await fnv(`public.rider_delivery_proof_state($1::uuid)`, [B.a])).done === true);

// Taking it again before completion: the newer one counts, the older stays on record.
const pathB2 = `${B.o}/${B.a}/proofphoto0002.webp`;
await put(pathB2, RIDER1, "image/webp");
ok("the photo can be taken again before completion", (await attach(B.a, pathB2)) === null
  && (await one(`select count(*)::int n from delivery_proofs where assignment_id = $1 and superseded_at is null`, [B.a])).n === 1
  && (await one(`select superseded_at from delivery_proofs where storage_path = $1`, [pathB])).superseded_at != null);
ok("a wrong code is still a wrong code", (await verify(B.a, codeB === "111111" ? "222222" : "111111")).code === "OTP_INCORRECT" && (await tries(B.o)) === 1);
const doneB = await verify(B.a, codeB);
ok("with the photo, the right code completes the delivery", doneB.ok === true && doneB.status === "delivered" && (await one(`select status from orders where id = $1`, [B.o])).status === "delivered");
ok("completing again is harmless", (await verify(B.a, codeB)).already === true && (await one(`select count(*)::int n from order_status_history where order_id = $1 and status = 'delivered'`, [B.o])).n === 1);
const pathB3 = `${B.o}/${B.a}/proofphoto0003.jpg`;
await put(pathB3, RIDER1);
ok("after completion the rider cannot replace the photo", /PROOF_LOCKED/.test(await attach(B.a, pathB3) ?? ""));
await as(null);
ok("a proof row cannot be edited", /PROOF_IMMUTABLE/.test(await err(`update delivery_proofs set storage_path = 'x' where storage_path = $1`, [pathB2]) ?? ""));
ok("or deleted", /PROOF_IMMUTABLE/.test(await err(`delete from delivery_proofs where storage_path = $1`, [pathB2]) ?? ""));

console.log("Who can read");
const seen = async (uid) => (await asRole("authenticated", uid, `select storage_path from delivery_proofs where order_id = $1`, [B.o])).rows.length;
ok("the customer, the rider and an admin can read the record; another customer and another rider cannot",
  (await seen(CUST)) === 2 && (await seen(RIDER1)) === 2 && (await seen(ADMIN)) === 2 && (await seen(CUST2)) === 0 && (await seen(RIDER2)) === 0);
ok("nobody can write the table directly", /permission denied|row-level security/.test((await asRole("authenticated", RIDER1, `insert into delivery_proofs (order_id, assignment_id, rider_id, kind, storage_path) select order_id, assignment_id, rider_id, 'photo', 'x/y/z.jpg' from delivery_proofs limit 1`)).error ?? ""));
const can = async (fn, uid, name) => { await as(uid); return fnv(`public.${fn}($1)`, [name]); };
ok("storage read rule: customer, rider, admin yes; others no", (await can("_can_read_delivery_proof", CUST, pathB2)) && (await can("_can_read_delivery_proof", RIDER1, pathB2)) && (await can("_can_read_delivery_proof", ADMIN, pathB2))
  && !(await can("_can_read_delivery_proof", CUST2, pathB2)) && !(await can("_can_read_delivery_proof", RIDER2, pathB2)));
ok("storage upload rule: only into a delivery the rider holds now", (await can("_can_upload_delivery_proof", RIDER2, `${C.o}/${C.a}/proofphoto0009.jpg`)) === true
  && (await can("_can_upload_delivery_proof", RIDER1, `${C.o}/${C.a}/proofphoto0009.jpg`)) === false
  && (await can("_can_upload_delivery_proof", RIDER1, pathB3)) === false // delivered
  && (await can("_can_upload_delivery_proof", RIDER2, `${C.o}/${C.a}/proof.exe`)) === false
  && (await can("_can_upload_delivery_proof", CUST, `${C.o}/${C.a}/proofphoto0009.jpg`)) === false);

console.log("Staff exception");
const codeC = await code(C.o);
ok("a rider cannot waive the photo", /FORBIDDEN/.test(await (async () => { await as(RIDER2); return err(`select public.admin_waive_delivery_proof($1::uuid, 'camera is broken on the phone')`, [C.o]); })() ?? ""));
await as(ADMIN);
ok("a waiver needs a real reason", /REASON_REQUIRED/.test(await err(`select public.admin_waive_delivery_proof($1::uuid, 'ok')`, [C.o]) ?? ""));
ok("an admin can allow one delivery without a photo", (await fnv(`public.admin_waive_delivery_proof($1::uuid, 'Rider phone camera is broken, customer confirmed on call')`, [C.o])).ok === true
  && (await fnv(`public.admin_waive_delivery_proof($1::uuid, 'Rider phone camera is broken, customer confirmed on call')`, [C.o])).already === true);
ok("the waiver is on the audit trail with who and why", (await one(`select count(*)::int n from audit_logs where action = 'delivery.proof_waived' and entity_id = $1 and actor_id = $2 and after_data ->> 'reason' like 'Rider phone camera%'`, [C.o, ADMIN])).n === 1);
ok("the customer's code is still needed after a waiver", (await verify(C.a, codeC === "111111" ? "222222" : "111111", RIDER2)).code === "OTP_INCORRECT" && (await verify(C.a, codeC, RIDER2)).status === "delivered");
ok("a waiver is not possible once delivered", /NO_ACTIVE_DELIVERY/.test(await (async () => { await as(ADMIN); return err(`select public.admin_waive_delivery_proof($1::uuid, 'trying after the delivery is done')`, [C.o]); })() ?? ""));

console.log("Limits and support completion");
await as(null); await q(`update settings set value = '2'::jsonb where key = 'delivery_photo_max_photos'`);
const D = await atTheDoor();
for (const n of [1, 2, 3]) await put(`${D.o}/${D.a}/retakephoto000${n}.jpg`, RIDER1);
ok("the photo can only be taken again so many times", (await attach(D.a, `${D.o}/${D.a}/retakephoto0001.jpg`)) === null && (await attach(D.a, `${D.o}/${D.a}/retakephoto0002.jpg`)) === null && /PROOF_LIMIT/.test(await attach(D.a, `${D.o}/${D.a}/retakephoto0003.jpg`) ?? ""));
const E = await atTheDoor();
await as(ADMIN);
ok("support completion (reason required, audited) needs no photo, as before", (await fnv(`public.admin_confirm_delivery($1::uuid, 'Customer confirmed on a call that the bag was received', true)`, [E.o])).status === "delivered");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
