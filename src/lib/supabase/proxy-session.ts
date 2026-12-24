import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import { env, isSupabaseConfigured } from "@/lib/env";
import { safeNext } from "@/lib/safe-next";
import { isTransientAuthError } from "@/lib/supabase/auth-errors";
import { REALM_HEADER, isSessionCookie, realmCookieOptions, realmForRequest, shopCookieName, staffCookieName } from "@/lib/supabase/realm";

const ROLE_HOME: Record<string, string> = { rider: "/rider", admin: "/admin", super_admin: "/admin", customer: "/" };

const ALL_ROLES = ["customer", "rider", "admin", "super_admin"];
const PROTECTED: { prefix: string; roles: string[] }[] = [
  { prefix: "/admin", roles: ["admin", "super_admin"] },
  { prefix: "/rider", roles: ["rider", "customer", "admin", "super_admin"] }, // applicants (customers) see their application status
  { prefix: "/account", roles: ALL_ROLES },
  { prefix: "/orders", roles: ALL_ROLES },
  { prefix: "/checkout", roles: ALL_ROLES },
];

/** Refreshes the Supabase session cookie and enforces role-based route access. */
export async function updateSession(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    // Let the /setup page render; everything else redirects there with a clear message.
    if (request.nextUrl.pathname.startsWith("/setup") || request.nextUrl.pathname.startsWith("/api")) return NextResponse.next({ request });
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  // Which sign-in this request belongs to (shop, or staff = admin + rider app). Set here and nowhere else:
  // an incoming copy of the header is overwritten.
  const realm = realmForRequest(request.nextUrl.pathname, request.headers.get("referer"), request.nextUrl.origin);
  request.headers.set(REALM_HEADER, realm);

  let response = NextResponse.next({ request });
  // Session cookies written during this request (a refreshed or cleared session) and the no-cache headers
  // that must travel with them. They go on whatever is finally sent, redirects included: a redirect that
  // dropped them left the browser holding the token that had just been used up.
  const written = new Map<string, { value: string; options: Parameters<typeof response.cookies.set>[2] }>();
  let noCache: Record<string, string> = {};
  const carry = (res: NextResponse) => {
    written.forEach(({ value, options }, name) => res.cookies.set(name, value, options));
    Object.entries(noCache).forEach(([key, value]) => res.headers.set(key, value));
    return res;
  };
  const redirectTo = (url: URL) => carry(NextResponse.redirect(url));
  const writeCookie = (name: string, value: string, options: CookieOptions) => {
    if (value) request.cookies.set(name, value); else request.cookies.delete(name);
    written.set(name, { value, options });
    response = carry(NextResponse.next({ request }));
  };
  await moveStaffSessionOutOfShop(request, writeCookie, (h) => { if (Object.keys(h).length) noCache = h; });

  const supabase = createServerClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    cookieOptions: realmCookieOptions(realm, env.supabaseUrl),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value, options }) => { request.cookies.set(name, value); written.set(name, { value, options }); });
        // The library sends the headers only with its first write; keep them for every later one.
        if (headers && Object.keys(headers).length) noCache = headers;
        response = carry(NextResponse.next({ request }));
      },
    },
  });

  // Local JWT verification (asymmetric signing keys): no Auth round trip per request. An expired
  // session is refreshed here and the new cookies are written to the response.
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const user = claims?.claims?.sub ? { id: claims.claims.sub, is_anonymous: Boolean(claims.claims.is_anonymous) } : null;
  // The session could not be checked just now (Supabase Auth did not answer while a refresh was due). That
  // is not "signed out": the cookies are untouched and will very likely work on the next try.
  const unsure = !user && isTransientAuthError(claimsError);
  const path = request.nextUrl.pathname;
  const portal = path === "/admin" || path.startsWith("/admin/") ? "admin" : path === "/rider" || path.startsWith("/rider/") ? "rider" : null;
  const portalLogin = portal ? `/${portal}/login` : null;

  // Staff login pages are public. Someone already signed in with the right access goes straight in.
  if (portalLogin && path === portalLogin) {
    if (user && !user.is_anonymous) {
      const me = await profileFor(supabase, user.id);
      const isAdmin = me.role === "admin" || me.role === "super_admin";
      // The rider app also admits admin accounts (the owner rides with theirs), so an admin who is already
      // signed in is not asked for a password again. Not when they were sent here to switch accounts
      // (`denied`, from the rider gate) or have just signed out: forwarding then would loop.
      const sp = request.nextUrl.searchParams;
      const inside = me.known && me.active && (portal === "admin" ? isAdmin : me.role === "rider" || (isAdmin && !sp.get("denied") && !sp.get("signed_out")));
      const home = portal === "admin" ? "/admin" : "/rider";
      if (inside) return redirectTo(new URL(safeNext(sp.get("next"), home, home), request.url));
    }
    return response;
  }

  const rule = PROTECTED.find((r) => path === r.prefix || path.startsWith(r.prefix + "/"));
  // Sending someone to a sign-in page here would look exactly like being logged out, on a staff screen in
  // the middle of work, when nothing has happened to their sign-in. Say what is going on and try again.
  if (rule && unsure) return carry(checkingSignIn(request, portalLogin ?? "/login"));
  if (rule) {
    const back = path + request.nextUrl.search;
    // Customer pages (account, orders, checkout) show their own "Please login" screen inside the shop frame.
    if (!user && !portalLogin) return response;
    // Admin and rider areas need a real (non-guest) account; each portal has its own sign-in page.
    if (!user || (portalLogin && user.is_anonymous)) {
      const url = new URL(portalLogin ?? "/login", request.url);
      url.searchParams.set("next", back);
      return redirectTo(url);
    }
    const me = await profileFor(supabase, user.id);
    // The role could not be read just now (the database did not answer, twice). On a staff screen that is
    // "could not check", never "no access": it used to send a signed-in admin or rider to the login page.
    if (portal && !me.known) return carry(checkingSignIn(request, portalLogin ?? "/login"));
    // Both staff apps need an active profile: a deactivated rider's open session used to keep the rider
    // screens (only the admin was checked). Suspending the rider record is still what stops offers.
    const allowed = rule.roles.includes(me.role) && (!portal || me.active);
    if (!allowed) {
      if (portalLogin) {
        // Signed in, but not with a staff account: the portal's login page explains and offers a switch.
        const url = new URL(portalLogin, request.url);
        url.searchParams.set("next", back);
        url.searchParams.set("denied", "1");
        return redirectTo(url);
      }
      return redirectTo(new URL(ROLE_HOME[me.role] ?? "/", request.url));
    }
    response.headers.set("x-user-role", me.role);
  }

  // Signed-in users skip the customer sign-in pages — except guests (they sign in to keep their cart) and
  // anyone sent here with a reason to switch accounts.
  if (user && !user.is_anonymous && !request.nextUrl.searchParams.get("reason") && (path === "/login" || path === "/register")) {
    const me = await profileFor(supabase, user.id);
    return redirectTo(new URL(safeNext(request.nextUrl.searchParams.get("next"), ROLE_HOME[me.role] ?? "/"), request.url));
  }
  return response;
}

const STAFF_ROLES = new Set(["admin", "super_admin", "rider"]);
/** The library's own defaults (DEFAULT_COOKIE_OPTIONS in @supabase/ssr). */
const COOKIE_OPTIONS: CookieOptions = { path: "/", sameSite: "lax", httpOnly: false, maxAge: 400 * 24 * 60 * 60 };

/** Unverified peek at the stored session's access token: was it opened with a password? */
function signedInWithPassword(all: { name: string; value: string }[], name: string): boolean {
  try {
    const parts = all.filter((c) => isSessionCookie(c.name, name))
      .sort((a, b) => (a.name === name ? -1 : b.name === name ? 1 : Number(a.name.slice(name.length + 1)) - Number(b.name.slice(name.length + 1))));
    let raw = parts.map((c) => c.value).join("");
    if (raw.startsWith("base64-")) raw = fromBase64Url(raw.slice(7));
    const token = (JSON.parse(raw) as { access_token?: string }).access_token ?? "";
    const payload = JSON.parse(fromBase64Url(token.split(".")[1] ?? "")) as { amr?: { method?: string }[] };
    return Array.isArray(payload.amr) && payload.amr.some((m) => m?.method === "password");
  } catch {
    return false;
  }
}
function fromBase64Url(v: string) {
  const b64 = v.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}
const NO_CACHE = { "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0", Expires: "0", Pragma: "no-cache" };

/**
 * Until 26 Nov 2026 the shop, the admin and the rider app shared one session cookie. A staff sign-in
 * (email or PIN + password, `amr` = password; customers sign in by OTP) still sitting in the shop's cookie
 * is MOVED to the staff cookie: the admin stays signed in without signing in again, and the shop stops
 * showing the staff account. Moved, never copied: two cookies holding one refresh token would use it up
 * for each other and sign both out. If the staff cookie already holds a session, the shop's copy is only
 * dropped from this browser. A customer's session (OTP, guest) is never touched, and an account that is not
 * staff stays where it is. Nothing is revoked on the Auth server.
 */
async function moveStaffSessionOutOfShop(
  request: NextRequest,
  write: (name: string, value: string, options: CookieOptions) => void,
  onHeaders: (h: Record<string, string>) => void,
) {
  const shopName = shopCookieName(env.supabaseUrl);
  const staffName = staffCookieName(env.supabaseUrl);
  const all = request.cookies.getAll();
  if (!all.some((c) => isSessionCookie(c.name, shopName))) return;
  // A cheap first look without the network: only a password sign-in can be a staff one. The decision
  // itself rests on the verified claims and the profile below.
  if (!signedInWithPassword(all, shopName)) return;

  // Read the shop session on its own; a refresh it needs is captured here, not written as the shop's.
  const shop = new Map(all.filter((c) => isSessionCookie(c.name, shopName)).map((c) => [c.name, c.value]));
  const client = createServerClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll: () => [...shop].map(([name, value]) => ({ name, value })),
      setAll: (list, headers) => { list.forEach(({ name, value }) => { if (value) shop.set(name, value); else shop.delete(name); }); if (headers) onHeaders(headers); },
    },
  });
  // Not staff (or not readable): the session stays the shop's, and if reading it refreshed or cleared the
  // tokens, the shop gets exactly that, as it would have from its own client.
  const keepShop = () => {
    for (const [name, value] of shop) if (request.cookies.get(name)?.value !== value) write(name, value, COOKIE_OPTIONS);
    for (const c of all) if (isSessionCookie(c.name, shopName) && !shop.has(c.name)) write(c.name, "", { ...COOKIE_OPTIONS, maxAge: 0 });
  };
  const { data } = await client.auth.getClaims();
  const claims = data?.claims;
  const amr = Array.isArray(claims?.amr) ? (claims.amr as { method?: string }[]) : [];
  if (!claims?.sub || claims.is_anonymous || !amr.some((m) => m?.method === "password")) { keepShop(); return; }
  const { data: profile } = await client.from("profiles").select("role").eq("id", claims.sub).maybeSingle();
  if (!profile || !STAFF_ROLES.has(profile.role)) { keepShop(); return; }

  const options = COOKIE_OPTIONS;
  const staffHeld = all.some((c) => isSessionCookie(c.name, staffName));
  if (!staffHeld) {
    for (const [name, value] of shop) if (value) write(staffName + name.slice(shopName.length), value, options);
  }
  for (const c of all) if (isSessionCookie(c.name, shopName)) write(c.name, "", { ...options, maxAge: 0 });
  onHeaders(NO_CACHE);
}

/**
 * "Could not check your sign-in": a small page (503) that tries the same address again by itself. Used only
 * for the signed-in areas, and only when the check itself failed. It names nobody and reads no data.
 */
function checkingSignIn(request: NextRequest, signIn: string) {
  if (request.method !== "GET") return NextResponse.json({ error: "Could not confirm your sign-in just now. Try again." }, { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="5"><title>Checking your sign-in | Merta Deal</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f7f5;color:#1f2933;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}main{max-width:22rem;padding:1.5rem;text-align:center}h1{margin:0 0 .5rem;font-size:1.25rem}p{margin:0 0 1rem;color:#52606d;font-size:.9375rem}a{display:inline-block;margin:.25rem .375rem;padding:.625rem 1.125rem;border-radius:.75rem;font-weight:600;text-decoration:none}a.go{background:#15803d;color:#fff}a.alt{color:#15803d}</style></head><body><main><h1>Checking your sign-in</h1><p>We could not confirm your sign-in just now. This is usually a short connection problem, and you have not been signed out. This page tries again in a few seconds.</p><a class="go" href="">Try again now</a><a class="alt" href="${signIn}">Sign in again</a></main></body></html>`;
  return new NextResponse(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Retry-After": "5", "Cache-Control": "no-store" } });
}

/**
 * Role and active flag from the profile (never from user-editable metadata). `known: false` means the read
 * failed twice (network, timeout): the role then reads as the least privileged one, and callers that would
 * refuse a staff screen over it must say "could not check" instead.
 */
async function profileFor(supabase: ReturnType<typeof createServerClient<Database>>, userId: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.from("profiles").select("role, is_active").eq("id", userId).maybeSingle();
    if (!error) return { role: data?.role ?? "customer", active: data?.is_active ?? false, known: true };
  }
  return { role: "customer" as const, active: false, known: false };
}
