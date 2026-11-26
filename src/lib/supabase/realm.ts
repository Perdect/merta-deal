/**
 * Which sign-in a request belongs to. The shop and the staff apps (admin, rider app) keep separate sessions
 * in the same browser (26 Nov 2026, the owner's request): signing in at the shop with a mobile number no
 * longer signs the admin out, and signing in to the admin no longer makes the shop show the admin account.
 *
 * - `shop` keeps the library's default cookie (`sb-<ref>-auth-token`), so customers stay signed in.
 * - `staff` uses its own cookie (`sb-<ref>-staff-auth-token`) for /admin, /rider, the staff label links
 *   (/q) and /api/admin. Other /api routes follow the page that called them (the Referer); server actions
 *   are posted to the page's own address, so they follow the page too.
 *
 * The proxy decides the realm and passes it on in `REALM_HEADER` (any incoming copy is overwritten); the
 * server client reads it, the browser client reads the address bar. The realm only chooses which cookie is
 * read: every query is still authorised by RLS for whoever that cookie belongs to.
 */
export type Realm = "shop" | "staff";

export const REALM_HEADER = "x-md-realm";

const STAFF_PATH = /^\/(admin|rider|q|setup|api\/admin)(\/|$)/;

export function realmForPath(path: string): Realm {
  return STAFF_PATH.test(path) ? "staff" : "shop";
}

/** The realm of a request: its own path, or for other /api routes the page that called it. */
export function realmForRequest(path: string, referer: string | null, origin: string): Realm {
  if (STAFF_PATH.test(path)) return "staff";
  if (path.startsWith("/api/") && referer) {
    try {
      const from = new URL(referer);
      if (from.origin === origin) return realmForPath(from.pathname);
    } catch { /* not a URL: the shop */ }
  }
  return "shop";
}

/** Project ref from the Supabase URL: the library's default cookie name is built from it. */
function projectRef(supabaseUrl: string) {
  try { return new URL(supabaseUrl).hostname.split(".")[0]; } catch { return "local"; }
}

/** The shop's (default) session cookie name. Long sessions are split into `<name>.0`, `<name>.1`, … */
export function shopCookieName(supabaseUrl: string) {
  return `sb-${projectRef(supabaseUrl)}-auth-token`;
}

export function staffCookieName(supabaseUrl: string) {
  return `sb-${projectRef(supabaseUrl)}-staff-auth-token`;
}

/** `cookieOptions` for a Supabase client of this realm (`undefined` = the library default, i.e. the shop). */
export function realmCookieOptions(realm: Realm, supabaseUrl: string): { name: string } | undefined {
  return realm === "staff" ? { name: staffCookieName(supabaseUrl) } : undefined;
}

/** True for the session cookie itself or one of its chunks (`name`, `name.0`, `name.1`, …). */
export function isSessionCookie(cookie: string, name: string) {
  return cookie === name || (cookie.startsWith(name + ".") && /^\d+$/.test(cookie.slice(name.length + 1)));
}
