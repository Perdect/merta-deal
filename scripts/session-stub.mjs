#!/usr/bin/env node
/**
 * LOCAL TEST ONLY: a stand-in for the parts of Supabase that the sign-in and session code talks to, so
 * sign-in, sign-out, switching accounts, expired and ended sessions, several tabs and the admin / rider /
 * customer boundaries can be exercised in a browser without touching the real project or a real person.
 *
 *   node scripts/session-stub.mjs            # listens on http://localhost:54321 (what .env.local points at)
 *   then start the app against it (launch config "merta-deal-session-test") and use the accounts below.
 *
 * It keeps everything in memory and forgets it on exit. It is not a database: every table read answers
 * with nothing except the few rows the session code needs (profiles, delivery_partners), so shop pages
 * come up empty. It mimics Supabase Auth closely enough for the behaviour under test:
 *   - sessions and single-use refresh tokens that rotate; an unknown refresh token is refused (400);
 *   - `POST /logout?scope=local` ends one session, `scope=global` ends every session of that user
 *     (the difference this stub exists to show);
 *   - `GET /user` refuses a token whose session has ended (403), as the real service does;
 *   - mobile + OTP sign-in creates the account at the first verify; anonymous sign-up makes a guest.
 * Tokens carry `amr` (password / otp / anonymous) like the real ones. Tokens are HS256 with a throwaway secret, so the app's `getClaims()` falls back to asking `/user`.
 *
 * Control endpoints for tests (never present on the real service):
 *   GET  /__stub/state                       sessions per account and the log of auth calls
 *   POST /__stub/config  {"accessTtl":95}    lifetime in seconds of access tokens issued from now on
 *   POST /__stub/end     {"account":"rider"} end that account's sessions as if from another device
 *   POST /__stub/fail    {"auth":true}       make every /auth call fail with 503 until switched off
 *   POST /__stub/fail    {"rest":true}       make every table read / function call fail with 503 (a database
 *                                            that is not answering) until switched off; the sign-in itself is fine
 *
 * The accounts are invented. Their sign-in details are test values for this stub only.
 */
import http from "node:http";
import crypto from "node:crypto";

const PORT = Number(process.env.STUB_PORT ?? 54321);
const SECRET = "session-stub-secret-not-used-anywhere-else";
export const OTP = "246810";
const uid = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

/** key → account. `phone` on an auth account is the OTP sign-in; `profilePhone` is only what the profile row carries. */
const ACCOUNTS = {
  admin: { id: uid(1), email: "admin@stub.test", password: "stub-admin-pass", role: "super_admin", name: "Stub Admin", profilePhone: "9000000001" },
  rider: { id: uid(2), email: "rider@stub.test", password: "stub-rider-pass", role: "rider", name: "Stub Rider", profilePhone: "9000000002", partner: "active" },
  pending: { id: uid(3), email: "pending@stub.test", password: "stub-pending-pass", role: "rider", name: "Stub Pending", profilePhone: "9000000003", partner: "pending" },
  customer: { id: uid(4), phone: "919000000004", role: "customer", name: "Stub Customer", profilePhone: "9000000004" },
  // The rider's own mobile, signed in at the shop by OTP: a second, separate customer account.
  twin: { id: uid(5), phone: "919000000002", role: "customer", name: "Stub Rider", profilePhone: "9000000002" },
};
const users = new Map(Object.values(ACCOUNTS).map((a) => [a.id, { ...a, anonymous: false }]));
const sessions = new Map();      // session id → { userId }
const refreshTokens = new Map(); // token → { sessionId, used }
const log = [];
let accessTtl = 3600;
let failAuth = false;
let failRest = false;
let seq = 100;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function sign(payload) {
  const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}`;
  return `${unsigned}.${crypto.createHmac("sha256", SECRET).update(unsigned).digest("base64url")}`;
}
function verify(token) {
  const [h, p, s] = String(token ?? "").split(".");
  if (!h || !p || !s) return null;
  if (crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url") !== s) return null;
  try { return JSON.parse(Buffer.from(p, "base64url").toString()); } catch { return null; }
}
const publicUser = (u) => ({
  id: u.id, aud: "authenticated", role: "authenticated", email: u.email ?? "", phone: u.phone ?? "", is_anonymous: u.anonymous,
  app_metadata: { provider: u.anonymous ? "anonymous" : u.email ? "email" : "phone" }, user_metadata: { full_name: u.name ?? null },
  phone_confirmed_at: u.phone ? "2026-01-01T00:00:00Z" : null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
});
function issue(user, sessionId = crypto.randomUUID(), method = sessions.get(sessionId)?.method ?? "password") {
  sessions.set(sessionId, { userId: user.id, method });
  const now = Math.floor(Date.now() / 1000);
  const refresh = crypto.randomBytes(9).toString("base64url");
  refreshTokens.set(refresh, { sessionId, used: false });
  const access_token = sign({ sub: user.id, session_id: sessionId, role: "authenticated", aud: "authenticated", email: user.email ?? "", phone: user.phone ?? "", is_anonymous: user.anonymous, amr: [{ method, timestamp: now }], user_metadata: { full_name: user.name ?? null }, iat: now, exp: now + accessTtl });
  return { access_token, token_type: "bearer", expires_in: accessTtl, expires_at: now + accessTtl, refresh_token: refresh, user: publicUser(user) };
}
function endSessions(match) {
  for (const [sid, s] of sessions) if (match(sid, s)) { sessions.delete(sid); for (const [t, r] of refreshTokens) if (r.sessionId === sid) refreshTokens.delete(t); }
}
/** The signed-in user of a request, or null: the token must verify, be unexpired and belong to a live session. */
function caller(req) {
  const claims = verify((req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
  if (!claims?.sub || !claims.session_id) return null;
  if (claims.exp < Math.floor(Date.now() / 1000)) return { expired: true };
  const live = sessions.get(claims.session_id);
  return live && live.userId === claims.sub ? { user: users.get(claims.sub), sessionId: claims.session_id } : { ended: true, claims };
}
const profileRow = (u) => ({ id: u.id, full_name: u.name ?? null, phone: u.profilePhone ?? null, email: u.email ?? null, role: u.role, is_active: true, is_guest: u.anonymous, avatar_url: null, wallet_balance: 0, preferences: {}, created_at: "2026-01-01T00:00:00Z" });
const partnerRow = (u) => ({ id: `d${u.id.slice(1)}`, user_id: u.id, city_id: null, vehicle_type: "bike", vehicle_number: null, license_number: null, aadhaar_last4: "0000", emergency_contact: null, status: u.partner, is_online: false, rating: 0, total_deliveries: 0, last_seen_at: null, created_at: "2026-01-01T00:00:00Z" });
const last10 = (v) => String(v ?? "").replace(/\D/g, "").slice(-10);

function send(res, status, body, headers = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range", ...headers });
  res.end(text);
}
const readBody = (req) => new Promise((resolve) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); } }); });

async function auth(req, res, url) {
  const path = url.pathname.replace("/auth/v1", "");
  const body = req.method === "POST" || req.method === "PUT" ? await readBody(req) : {};
  const note = (event, extra = {}) => log.push({ at: new Date().toISOString(), event, ...extra });
  if (failAuth) { note("unavailable", { path }); return send(res, 503, { code: 503, msg: "stub: auth switched off" }); }
  if (path === "/.well-known/jwks.json") return send(res, 200, { keys: [] });
  if (path === "/token" && url.searchParams.get("grant_type") === "password") {
    const user = [...users.values()].find((u) => u.password && ((body.email && u.email === String(body.email).toLowerCase()) || (body.phone && u.phone === last10(body.phone).padStart(12, "91"))));
    if (!user || user.password !== body.password) { note("login_refused"); return send(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }); }
    note("login", { account: user.name });
    return send(res, 200, issue(user, undefined, "password"));
  }
  if (path === "/token" && url.searchParams.get("grant_type") === "refresh_token") {
    const row = refreshTokens.get(body.refresh_token);
    if (!row || !sessions.has(row.sessionId)) { note("refresh_refused"); return send(res, 400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" }); }
    row.used = true; // the real service keeps the previous token usable for a short while; so does this
    const user = users.get(sessions.get(row.sessionId).userId);
    note("token_refreshed", { account: user.name });
    return send(res, 200, issue(user, row.sessionId, sessions.get(row.sessionId).method));
  }
  if (path === "/otp") { note("otp_requested"); return send(res, 200, {}); }
  if (path === "/verify") {
    if (String(body.token) !== OTP) { note("otp_refused"); return send(res, 403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" }); }
    const phone = `91${last10(body.phone)}`;
    let user = [...users.values()].find((u) => u.phone === phone);
    if (!user) { user = { id: uid(++seq), phone, role: "customer", name: null, profilePhone: last10(phone), anonymous: false }; users.set(user.id, user); note("user_signedup", { via: "phone" }); }
    note("login", { account: user.name ?? "(new phone account)", via: "otp" });
    return send(res, 200, issue(user, undefined, "otp"));
  }
  if (path === "/signup" && !body.email && !body.phone) {
    const user = { id: uid(++seq), role: "customer", name: "Guest", anonymous: true }; users.set(user.id, user);
    note("guest_created");
    return send(res, 200, issue(user, undefined, "anonymous"));
  }
  if (path === "/logout") {
    const who = caller(req);
    const scope = url.searchParams.get("scope") ?? "global";
    if (!who?.user) { note("logout_refused", { scope }); return send(res, 403, { code: 403, error_code: "session_not_found", msg: "Session not found" }); }
    if (scope === "global") endSessions((_sid, s) => s.userId === who.user.id);
    else if (scope === "others") endSessions((sid, s) => s.userId === who.user.id && sid !== who.sessionId);
    else endSessions((sid) => sid === who.sessionId);
    note("logout", { account: who.user.name, scope });
    res.writeHead(204, { "access-control-allow-origin": "*" }); return res.end();
  }
  if (path === "/user" && req.method === "GET") {
    const who = caller(req);
    if (!who?.user) return send(res, who?.ended ? 403 : 401, who?.ended ? { code: 403, error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" } : { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    return send(res, 200, publicUser(who.user));
  }
  return send(res, 404, { msg: `stub: no auth route ${path}` });
}

async function rest(req, res, url) {
  const path = url.pathname.replace("/rest/v1", "");
  const who = caller(req);
  const me = who?.user ?? null;
  const single = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
  const rows = (list) => (single ? (list.length === 1 ? send(res, 200, list[0]) : send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${list.length} rows` })) : send(res, 200, list, { "content-range": `0-${Math.max(list.length - 1, 0)}/${list.length}` }));
  if (failRest) return send(res, 503, { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying." });
  if (who?.expired) return send(res, 401, { code: "PGRST303", message: "JWT expired" });
  if (path.startsWith("/rpc/")) {
    const fn = path.slice(5);
    if (fn === "is_admin") return send(res, 200, Boolean(me && (me.role === "admin" || me.role === "super_admin")));
    if (fn === "my_rider_standing") {
      if (!me) return send(res, 200, { signed_in: false, partner: null, other_account: null, application: null });
      const other = me.phone ? [...users.values()].find((u) => u.id !== me.id && u.partner && u.profilePhone === last10(me.phone)) : null;
      return send(res, 200, { signed_in: true, partner: me.partner ?? null, other_account: other?.partner ?? null, application: null });
    }
    return send(res, 200, null);
  }
  const eq = (col) => (url.searchParams.get(col) ?? "").replace(/^eq\./, "");
  // Row-level security, as far as it matters here: a profile or partner row is only ever the caller's own.
  if (path === "/profiles") {
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 204);
    return rows(me && eq("id") === me.id ? [profileRow(me)] : []);
  }
  if (path === "/delivery_partners") {
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 204);
    return rows(me && me.partner && eq("user_id") === me.id ? [partnerRow(me)] : []);
  }
  if (req.method === "HEAD") { res.writeHead(200, { "content-range": "*/0", "access-control-allow-origin": "*", "access-control-expose-headers": "content-range" }); return res.end(); }
  if (req.method !== "GET") return send(res, 204);
  return rows([]);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (req.method === "OPTIONS") return send(res, 204);
  if (url.pathname.startsWith("/auth/v1")) return auth(req, res, url);
  if (url.pathname.startsWith("/rest/v1")) return rest(req, res, url);
  if (url.pathname === "/__stub/state") {
    const per = {};
    for (const s of sessions.values()) { const u = users.get(s.userId); const k = u.anonymous ? "guest" : u.name ?? "(new phone account)"; per[k] = (per[k] ?? 0) + 1; }
    return send(res, 200, { sessions: per, accessTtl, failAuth, log });
  }
  if (url.pathname === "/__stub/config") { const b = await readBody(req); if (Number(b.accessTtl) > 0) accessTtl = Number(b.accessTtl); return send(res, 200, { accessTtl }); }
  if (url.pathname === "/__stub/fail") { const b = await readBody(req); if ("auth" in b) failAuth = Boolean(b.auth); if ("rest" in b) failRest = Boolean(b.rest); return send(res, 200, { failAuth, failRest }); }
  if (url.pathname === "/__stub/end") {
    const b = await readBody(req); const a = ACCOUNTS[b.account];
    if (!a) return send(res, 400, { msg: "unknown account" });
    endSessions((_sid, s) => s.userId === a.id); log.push({ at: new Date().toISOString(), event: "ended_elsewhere", account: a.name });
    return send(res, 200, { ended: a.name });
  }
  return send(res, 501, { message: "session stub: only /auth/v1 and /rest/v1 are served" });
});
server.listen(PORT, "127.0.0.1", () => {
  console.log(`session stub on http://localhost:${PORT}`);
  console.log("ANON_KEY=" + sign({ role: "anon", iss: "session-stub", iat: 1700000000, exp: 4102444800 }));
});
