import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import { env, isSupabaseConfigured } from "@/lib/env";
import { safeNext } from "@/lib/safe-next";
import { isTransientAuthError } from "@/lib/supabase/auth-errors";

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
  const supabase = createServerClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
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
      const inside = portal === "admin" ? me.active && (me.role === "admin" || me.role === "super_admin") : me.active && me.role === "rider";
      const home = portal === "admin" ? "/admin" : "/rider";
      if (inside) return redirectTo(new URL(safeNext(request.nextUrl.searchParams.get("next"), home, home), request.url));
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

/**
 * "Could not check your sign-in": a small page (503) that tries the same address again by itself. Used only
 * for the signed-in areas, and only when the check itself failed. It names nobody and reads no data.
 */
function checkingSignIn(request: NextRequest, signIn: string) {
  if (request.method !== "GET") return NextResponse.json({ error: "Could not confirm your sign-in just now. Try again." }, { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="5"><title>Checking your sign-in | Merta Deal</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f7f5;color:#1f2933;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}main{max-width:22rem;padding:1.5rem;text-align:center}h1{margin:0 0 .5rem;font-size:1.25rem}p{margin:0 0 1rem;color:#52606d;font-size:.9375rem}a{display:inline-block;margin:.25rem .375rem;padding:.625rem 1.125rem;border-radius:.75rem;font-weight:600;text-decoration:none}a.go{background:#15803d;color:#fff}a.alt{color:#15803d}</style></head><body><main><h1>Checking your sign-in</h1><p>We could not confirm your sign-in just now. This is usually a short connection problem, and you have not been signed out. This page tries again in a few seconds.</p><a class="go" href="">Try again now</a><a class="alt" href="${signIn}">Sign in again</a></main></body></html>`;
  return new NextResponse(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Retry-After": "5", "Cache-Control": "no-store" } });
}

/** Role and active flag from the profile (never from user-editable metadata). */
async function profileFor(supabase: ReturnType<typeof createServerClient<Database>>, userId: string) {
  const { data } = await supabase.from("profiles").select("role, is_active").eq("id", userId).maybeSingle();
  return { role: data?.role ?? "customer", active: data?.is_active ?? false };
}
