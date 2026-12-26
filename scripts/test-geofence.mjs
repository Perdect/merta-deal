// 0083: service areas with a drawn boundary (geofence) and a stop / start switch.
// Loads every migration + seed into PGlite. Run from the project folder:
//   node scripts/test-geofence.mjs "$PWD"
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
// A second run must change nothing and must not fail (the cart patch finds its line already replaced).
await exec("0083 again", read("supabase/migrations/0083_service_areas.sql"));
console.log(`loaded ${migrations.length} migrations + seed`);

let pass = 0, fail = 0;
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const ok = (name, cond, detail = "") => { if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name} ${detail}`); } };
const as = async (uid) => db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
const err = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
const fnv = async (sql, params) => (await one(`select ${sql} as r`, params)).r;
const can = async (role, fn) => (await one(`select has_function_privilege($1, $2, 'execute') as r`, [role, fn])).r;
const ADMIN = "10000000-0000-4000-8000-000000000001";
const CUST = "30000000-0000-4000-8000-000000000002";
const CENTRAL = "b0000000-0000-4000-8000-000000000001", STATION = "b0000000-0000-4000-8000-000000000002";
const CITY = "a0000000-0000-4000-8000-000000000001";
const zoneOf = async (pin, lat, lng) => (await one(`select (public.find_zone($1, $2, $3)).id as id`, [pin, lat, lng])).id;
const status = (pin, lat, lng) => fnv(`public.service_status($1, $2, $3)`, [pin, lat, lng]);
const zone = (id) => one(`select * from delivery_zones where id = $1`, [id]);

await q(`update settings set value = '{"open":"00:00","close":"23:59"}'::jsonb where key = 'business_hours'`);
await q(`update settings set value = 'true'::jsonb where key = 'business_open'`);

// Places (Merta City): the clock tower in the middle, a village well outside every circle.
const MID = [26.6486, 74.0334], FAR = [26.75, 74.2], JODHPUR = [26.2389, 73.0243];

console.log("\ncircles, as before");
ok("every zone has a size", (await one(`select count(*)::int n from delivery_zones where area_km2 is null`)).n === 0);
ok("a circle's size is pi r squared", Math.abs(Number((await zone(CENTRAL)).area_km2) - Math.PI * 9) < 0.01);
ok("a pin in the middle of town is served", (await zoneOf(null, ...MID)) === CENTRAL);
ok("with equal circles the nearest centre decides", (await zoneOf(null, 26.6420, 74.0250)) === STATION);
ok("a pin outside every circle is not served", (await zoneOf(null, ...FAR)) == null);
ok("no pin: the pincode decides", (await zoneOf("341510", null, null)) != null);
ok("no pin, unknown pincode: not served", (await zoneOf("302001", null, null)) == null);
ok("nothing given: not served", (await zoneOf(null, null, null)) == null);

console.log("\nthe pin decides, not the pincode");
ok("a far pin is refused even with the town's pincode", (await zoneOf("341510", ...FAR)) == null);
ok("a pin in another city is refused with the town's pincode", (await zoneOf("341510", ...JODHPUR)) == null);
ok("a pin in town is served whatever the pincode says", (await zoneOf("999999", ...MID)) === CENTRAL);
{ const s = await status("341510", ...FAR); ok("the answer says outside", s.status === "outside" && s.serviceable === false && /does not deliver to this location yet\. We are working hard to serve you\./.test(s.message), JSON.stringify(s)); }
{ const s = await fnv(`public.check_serviceability($1, $2, $3)`, [null, ...MID]);
  ok("check_serviceability keeps its fields", s.serviceable === true && s.status === "ok" && s.zone_id === CENTRAL && s.city === "Merta City" && s.delivery_fee != null && s.eta_min_minutes != null && "express_supported" in s, JSON.stringify(s)); }
{ const s = await fnv(`public.check_serviceability($1, $2, $3)`, ["341510", ...FAR]); ok("check_serviceability says why not", s.serviceable === false && s.status === "outside" && !!s.message); }

console.log("\npoint in a boundary");
const SQUARE = [[26.640, 74.020], [26.640, 74.040], [26.660, 74.040], [26.660, 74.020]];
const inB = (lat, lng, b) => fnv(`public._point_in_boundary($1, $2, $3::jsonb)`, [lat, lng, JSON.stringify(b)]);
ok("inside a square", (await inB(26.650, 74.030, SQUARE)) === true);
ok("north of it", (await inB(26.661, 74.030, SQUARE)) === false);
ok("east of it", (await inB(26.650, 74.041, SQUARE)) === false);
ok("the same square drawn the other way round", (await inB(26.650, 74.030, [...SQUARE].reverse())) === true);
// An L: the notch (north-east quarter) is outside.
const ELL = [[26.640, 74.020], [26.640, 74.040], [26.650, 74.040], [26.650, 74.030], [26.660, 74.030], [26.660, 74.020]];
ok("inside the L's foot", (await inB(26.645, 74.035, ELL)) === true);
ok("inside the L's stem", (await inB(26.655, 74.025, ELL)) === true);
ok("the L's notch is outside", (await inB(26.655, 74.035, ELL)) === false);
ok("no boundary: nothing is inside", (await inB(26.650, 74.030, null)) === false);
{ const a = Number(await fnv(`public._boundary_area_km2($1::jsonb)`, [JSON.stringify(SQUARE)])); ok("a 2.2 km by 2.0 km square is about 4.4 square km", a > 4.2 && a < 4.6, String(a)); }

console.log("\ndrawing a boundary");
await as(CUST);
ok("a customer cannot draw", /FORBIDDEN/.test(await err(`select public.admin_set_zone_boundary($1::uuid, $2::jsonb)`, [CENTRAL, JSON.stringify(SQUARE)])));
ok("a customer cannot pause", /FORBIDDEN/.test(await err(`select public.admin_pause_zone($1::uuid, true)`, [CENTRAL])));
ok("a customer cannot read the staff map", /FORBIDDEN/.test(await err(`select public.admin_service_area_overview()`)));
ok("a customer cannot create an area", /FORBIDDEN/.test(await err(`select public.admin_create_service_area('X area', $1::jsonb)`, [JSON.stringify(SQUARE)])));
await as(ADMIN);
ok("two points are refused", /BOUNDARY_INVALID/.test(await err(`select public.admin_set_zone_boundary($1::uuid, $2::jsonb)`, [CENTRAL, JSON.stringify(SQUARE.slice(0, 2))])));
ok("a point that is not a place is refused", /BOUNDARY_INVALID/.test(await err(`select public.admin_set_zone_boundary($1::uuid, $2::jsonb)`, [CENTRAL, JSON.stringify([[26.6, 74.0], [126.6, 74.0], [26.7, 74.1]])])));
ok("words instead of points are refused", /BOUNDARY_INVALID/.test(await err(`select public.admin_set_zone_boundary($1::uuid, $2::jsonb)`, [CENTRAL, JSON.stringify([["a", "b"], [1, 2], [3, 4]])])));
ok("three points on one line are refused (no area)", /BOUNDARY_INVALID/.test(await err(`select public.admin_set_zone_boundary($1::uuid, $2::jsonb)`, [CENTRAL, JSON.stringify([[26.64, 74.02], [26.65, 74.02], [26.66, 74.02]])])));
ok("an unknown zone is refused", /ZONE_NOT_FOUND/.test(await err(`select public.admin_set_zone_boundary($1::uuid, $2::jsonb)`, ["b0000000-0000-4000-8000-0000000000ff", JSON.stringify(SQUARE)])));
ok("a boundary cannot be slipped in by a plain update either", /BOUNDARY_INVALID/.test(await err(`update delivery_zones set boundary = '[[1,2]]'::jsonb where id = $1`, [CENTRAL])));
const audits0 = (await one(`select count(*)::int n from audit_logs where action like 'zone.%'`)).n;
// A small boundary round the clock tower only: about 440 m by 400 m.
const SMALL = [[26.6466, 74.0314], [26.6466, 74.0354], [26.6506, 74.0354], [26.6506, 74.0314]];
const set = await fnv(`public.admin_set_zone_boundary($1::uuid, $2::jsonb)`, [CENTRAL, JSON.stringify(SMALL)]);
ok("the boundary is saved", set.points === 4 && Number(set.area_km2) > 0.1 && Number(set.area_km2) < 0.3, JSON.stringify(set));
{ const z = await zone(CENTRAL);
  ok("the zone's centre moved to the middle of the boundary", Math.abs(z.center_lat - 26.6486) < 0.0001 && Math.abs(z.center_lng - 74.0334) < 0.0001, `${z.center_lat},${z.center_lng}`);
  ok("its radius reaches the farthest corner (never under 0.5 km)", Number(z.radius_km) === 0.5, String(z.radius_km)); }
ok("the change is audited", (await one(`select count(*)::int n from audit_logs where action = 'zone.boundary_changed'`)).n === 1);
ok("inside the boundary: this zone (the smallest area wins)", (await zoneOf(null, ...MID)) === CENTRAL);
// 26.6520 is north of the boundary but well inside the zone's old 3 km circle.
ok("outside the boundary the zone's old circle no longer counts", (await zoneOf(null, 26.6520, 74.0334)) !== CENTRAL);
ok("...another zone's circle still serves that spot", (await zoneOf(null, 26.6520, 74.0334)) != null);

console.log("\nstop and start");
const p1 = await fnv(`public.admin_pause_zone($1::uuid, true, $2, null)`, [CENTRAL, "  Heavy   rain  "]);
ok("pausing one area changes one area", p1.changed === 1 && p1.paused === true, JSON.stringify(p1));
{ const z = await zone(CENTRAL); ok("the reason is tidied and who paused it is kept", z.paused_reason === "Heavy rain" && z.paused_by === ADMIN && z.paused_at != null && z.paused_until == null, JSON.stringify(z.paused_reason)); }
ok("a paused area takes no orders, and the bigger circle around it does not step in", (await zoneOf(null, ...MID)) == null);
{ const s = await status(null, ...MID); ok("the answer says paused, with the reason", s.status === "paused" && s.zone_id === CENTRAL && /paused in your area right now \(Heavy rain\)\. Please try again in a while\./.test(s.message), JSON.stringify(s)); }
ok("next door is still open", (await zoneOf(null, 26.6420, 74.0250)) === STATION);
ok("no pin: an open area with that pincode is preferred", (await zoneOf("341510", null, null)) != null);
{ const list = await fnv(`public.service_areas()`); const c = list.find((a) => a.id === CENTRAL);
  ok("the shop's map is told the area is paused", c && c.paused === true && c.paused_reason === "Heavy rain" && Array.isArray(c.boundary) && c.boundary.length === 4, JSON.stringify(c)); }
// The cart of a customer whose address is in the paused area.
const addr = (await one(`select id from addresses where user_id = $1 order by is_default desc limit 1`, [CUST])).id;
await q(`update addresses set lat = $2, lng = $3 where id = $1`, [addr, ...MID]);
const inv = (await one(`select id from inventory where stock_qty > 20 and selling_price between 100 and 400 order by selling_price limit 1`)).id;
await as(CUST); await q(`select public.clear_cart()`); await q(`select public.add_to_cart($1::uuid, 2)`, [inv]);
{ const s = await fnv(`public.cart_summary($1::uuid)`, [addr]); ok("the cart says delivery is paused, not 'not in your area'", s.serviceable === false && /paused in your area/.test(s.service_message), s.service_message); }
ok("an order cannot be placed in a paused area", /NOT_SERVICEABLE: Delivery is paused/.test(await err(`select public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr])));
ok("nothing was reserved by the refused order", (await one(`select reserved_qty from inventory where id = $1`, [inv])).reserved_qty === 0 || Number((await one(`select reserved_qty from inventory where id = $1`, [inv])).reserved_qty) === 0);
await as(ADMIN);
const p2 = await fnv(`public.admin_pause_zone($1::uuid, true, 'Heavy rain', 30)`, [CENTRAL]);
{ const z = await zone(CENTRAL); const mins = (new Date(z.paused_until) - Date.now()) / 60000; ok("pausing again with a time sets when it comes back", p2.changed === 1 && mins > 28 && mins < 31, String(mins)); }
{ const s = await status(null, ...MID); ok("the answer gives the time it is expected back", /It is expected back by \d{1,2}:\d\d [ap]m\./.test(s.message), s.message); }
await q(`update delivery_zones set paused_until = now() - interval '1 minute' where id = $1`, [CENTRAL]);
ok("when the time is up the area takes orders again by itself", (await zoneOf(null, ...MID)) === CENTRAL);
{ const list = await fnv(`public.service_areas()`); ok("...and the map no longer shows it paused", list.find((a) => a.id === CENTRAL).paused === false); }
ok("3 minutes is refused", /INVALID_MINUTES/.test(await err(`select public.admin_pause_zone($1::uuid, true, null, 3)`, [CENTRAL])));
ok("2 days is refused", /INVALID_MINUTES/.test(await err(`select public.admin_pause_zone($1::uuid, true, null, 2880)`, [CENTRAL])));
await fnv(`public.admin_pause_zone($1::uuid, true, null, null)`, [CENTRAL]);
const r1 = await fnv(`public.admin_pause_zone($1::uuid, false)`, [CENTRAL]);
{ const z = await zone(CENTRAL); ok("starting again clears the pause, its reason and its time", r1.changed === 1 && z.paused_at == null && z.paused_reason == null && z.paused_until == null && z.paused_by == null); }
ok("starting an area that is not paused changes nothing", (await fnv(`public.admin_pause_zone($1::uuid, false)`, [CENTRAL])).changed === 0);
await as(CUST);
{ const s = await fnv(`public.cart_summary($1::uuid)`, [addr]); ok("the cart is serviceable again", s.serviceable === true && s.zone?.id === CENTRAL, JSON.stringify(s.zone)); }
const placed = await fnv(`public.place_order($1::uuid, 'cod'::public.payment_method, 'standard', null)`, [addr]);
ok("and the order goes through", !!placed.order_id);
const placedStatus = (await one(`select status from orders where id = $1`, [placed.order_id])).status;
await as(ADMIN);
const all = await fnv(`public.admin_pause_zone(null, true, 'Shop closed today', null)`);
const active = (await one(`select count(*)::int n from delivery_zones where is_active`)).n;
ok("one tap stops every area", all.changed === active && (await zoneOf(null, 26.6420, 74.0250)) == null && (await zoneOf("341510", null, null)) == null, JSON.stringify(all));
{ const s = await status("341510", null, null); ok("without a pin the answer is still 'paused'", s.status === "paused", JSON.stringify(s)); }
ok("an order already placed is untouched by the stop", (await one(`select status from orders where id = $1`, [placed.order_id])).status === placedStatus && !["cancelled", "rejected"].includes(placedStatus), placedStatus);
const back = await fnv(`public.admin_pause_zone(null, false)`);
ok("one tap starts them all again", back.changed === active && (await zoneOf(null, 26.6420, 74.0250)) === STATION);
ok("every stop and start is audited", (await one(`select count(*)::int n from audit_logs where action in ('zone.paused','zone.resumed')`)).n >= active * 2 + 4);

console.log("\na pin is required (setting)");
await q(`update settings set value = 'true'::jsonb where key = 'geofence_pin_required'`);
ok("on: an address without a pin is not served", (await zoneOf("341510", null, null)) == null);
{ const s = await status("341510", null, null); ok("...and is asked for its exact location", s.status === "pin_required" && /exact location/.test(s.message), JSON.stringify(s)); }
ok("on: a pinned address is unaffected", (await zoneOf(null, ...MID)) === CENTRAL);
await q(`update settings set value = 'false'::jsonb where key = 'geofence_pin_required'`);
ok("the setting is public (the address form reads it)", (await one(`select is_public from settings where key = 'geofence_pin_required'`)).is_public === true);

console.log("\na new area drawn on the map");
const HAMLET = [[26.700, 74.100], [26.700, 74.110], [26.708, 74.110], [26.708, 74.100]];
ok("before: the hamlet is not served", (await zoneOf(null, 26.704, 74.105)) == null);
ok("a name is needed", /NAME_INVALID/.test(await err(`select public.admin_create_service_area(' ', $1::jsonb)`, [JSON.stringify(HAMLET)])));
ok("a boundary is needed", /BOUNDARY_INVALID/.test(await err(`select public.admin_create_service_area('Hamlet', null)`)));
const made = await fnv(`public.admin_create_service_area('Hamlet', $1::jsonb)`, [JSON.stringify(HAMLET)]);
{ const z = await zone(made.id);
  ok("the area is created in the live city with the shop's fee and times", z.city_id === CITY && z.is_active && Number(z.delivery_fee) === Number(await fnv(`public.get_setting_num('delivery_fee_base', 25)`)) && z.eta_max_minutes >= z.eta_min_minutes && z.pincode === "341510", JSON.stringify({ fee: z.delivery_fee, pin: z.pincode }));
  ok("its centre is the middle of what was drawn", Math.abs(z.center_lat - 26.704) < 0.0001 && Math.abs(z.center_lng - 74.105) < 0.0001); }
ok("after: the hamlet is served by it", (await zoneOf(null, 26.704, 74.105)) === made.id);
ok("just outside it: not served", (await zoneOf(null, 26.709, 74.105)) == null);
ok("creating is audited", (await one(`select count(*)::int n from audit_logs where action = 'zone.created'`)).n === 1);
// A no-go pocket: a small area inside a big one, stopped on its own.
const POCKET = [[26.6410, 74.0240], [26.6410, 74.0260], [26.6430, 74.0260], [26.6430, 74.0240]];
const pocket = await fnv(`public.admin_create_service_area('Flooded lane', $1::jsonb)`, [JSON.stringify(POCKET)]);
ok("a small area drawn inside a big one decides for its own streets", (await zoneOf(null, 26.6420, 74.0250)) === pocket.id);
await fnv(`public.admin_pause_zone($1::uuid, true, 'Road flooded', null)`, [pocket.id]);
ok("stopping the small area stops only those streets", (await zoneOf(null, 26.6420, 74.0250)) == null && (await zoneOf(null, 26.6450, 74.0250)) === STATION);
await q(`update delivery_zones set is_active = false where id = $1`, [pocket.id]);
ok("switching the small area off hands its streets back to the big one", (await zoneOf(null, 26.6420, 74.0250)) === STATION);

console.log("\nremoving a boundary, the staff map, who may call what");
const cleared = await fnv(`public.admin_set_zone_boundary($1::uuid, null)`, [CENTRAL]);
{ const z = await zone(CENTRAL); ok("removing the boundary goes back to the circle around the kept centre", cleared.points === 0 && z.boundary == null && Math.abs(Number(z.area_km2) - Math.PI * 0.25) < 0.01, JSON.stringify(cleared)); }
{ const o = await fnv(`public.admin_service_area_overview()`);
  ok("the staff map lists every zone, on or off", o.zones.length === (await one(`select count(*)::int n from delivery_zones`)).n);
  ok("it gives saved address points with the area that decides, and nothing else about them", o.points.length > 0 && o.points.every((p) => Object.keys(p).sort().join() === "lat,lng,zone_id"), JSON.stringify(o.points[0]));
  ok("it gives the shop and the far-pin limit", o.pickup && Number(o.max_pin_km) > 0 && o.pin_required === false && typeof o.no_pin_addresses === "number"); }
for (const f of ["_point_in_boundary(double precision, double precision, jsonb)", "_boundary_problem(jsonb)", "_boundary_area_km2(jsonb)", "_service_zone(text, double precision, double precision)", "_zone_paused(public.delivery_zones)", "_zone_contains(public.delivery_zones, double precision, double precision)", "_delivery_zone_derive()"]) {
  ok(`clients cannot call ${f.split("(")[0]}`, !(await can("authenticated", `public.${f}`)) && !(await can("anon", `public.${f}`)));
}
for (const f of ["find_zone(text, double precision, double precision)", "check_serviceability(text, double precision, double precision)", "service_status(text, double precision, double precision)", "service_areas()"]) {
  ok(`visitors can call ${f.split("(")[0]}`, (await can("anon", `public.${f}`)) && (await can("authenticated", `public.${f}`)));
}
for (const f of ["admin_set_zone_boundary(uuid, jsonb)", "admin_create_service_area(text, jsonb, uuid)", "admin_pause_zone(uuid, boolean, text, integer)", "admin_service_area_overview()"]) {
  ok(`a visitor who is not signed in cannot call ${f.split("(")[0]}`, !(await can("anon", `public.${f}`)));
}
ok("the migration's helper is gone", (await one(`select count(*)::int n from pg_proc where proname = '_migration_patch_fn'`)).n === 0);
ok("there is one cart_summary", (await one(`select count(*)::int n from pg_proc where proname = 'cart_summary' and pronamespace = 'public'::regnamespace`)).n === 1);
ok("zone audits were written only by the functions", (await one(`select count(*)::int n from audit_logs where action like 'zone.%'`)).n > audits0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
