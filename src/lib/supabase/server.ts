import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { isTransientAuthError as isTransient } from "@/lib/supabase/auth-errors";
import type { Database } from "@/types/database";
import { env } from "@/lib/env";
import { REALM_HEADER, realmCookieOptions, type Realm } from "@/lib/supabase/realm";

/**
 * Server Supabase client bound to the request cookies (Server Components, Route Handlers, Server Actions).
 * Built once per request: every data helper in a render shares the same client.
 */
export const createClient = cache(async () => {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  // The shop and the staff apps keep separate sign-ins; the proxy says which one this request is for.
  const realm: Realm = headerList.get(REALM_HEADER) === "staff" ? "staff" : "shop";
  return createServerClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    cookieOptions: realmCookieOptions(realm, env.supabaseUrl),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: cookies are refreshed by proxy.ts instead.
        }
      },
    },
  });
});

/** What a render needs to know about the signed-in person; the rest lives in `profiles`. */
export type AuthUser = { id: string; email: string | null; phone: string | null; is_anonymous: boolean; user_metadata: Record<string, unknown> };

/**
 * Who this request belongs to, and whether that answer can be relied on. The project signs its JWTs with
 * an asymmetric key, so `getClaims()` verifies the token locally against the published JWKS instead of a
 * round trip to Supabase Auth on every page (`getUser()` cost 150–250 ms each). Every data query still
 * carries the JWT and is authorised by RLS in Postgres, so nothing here is trusted beyond identifying the
 * row owner.
 *
 * `certain: false` means the session could not be checked just now (not that there is none). Callers that
 * would act on "nobody is signed in" — starting a guest session, telling the browser it is signed out —
 * must not do so on an uncertain answer, or a passing network fault would replace or drop a good sign-in.
 */
export const getAuthState = cache(async (): Promise<{ user: AuthUser | null; certain: boolean }> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (!error && data?.claims?.sub) {
    const c = data.claims;
    return { certain: true, user: { id: c.sub, email: c.email ?? null, phone: c.phone ?? null, is_anonymous: Boolean(c.is_anonymous), user_metadata: (c.user_metadata ?? {}) as Record<string, unknown> } };
  }
  if (error) return { user: null, certain: !isTransient(error) };
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (!user) return { user: null, certain: !isTransient(userError) };
  return { certain: true, user: { id: user.id, email: user.email ?? null, phone: user.phone ?? null, is_anonymous: Boolean(user.is_anonymous), user_metadata: (user.user_metadata ?? {}) as Record<string, unknown> } };
});

/** The signed-in auth user, resolved once per request (see `getAuthState`). */
export const getAuthUser = cache(async (): Promise<AuthUser | null> => (await getAuthState()).user);

export type SessionUser = { id: string; email: string | null; role: Database["public"]["Enums"]["user_role"]; fullName: string | null; phone: string | null; avatarUrl: string | null };

type OwnProfile = { role: Database["public"]["Enums"]["user_role"]; full_name: string | null; phone: string | null; avatar_url: string | null; is_active: boolean | null };
/**
 * The signed-in person's own profile row, read once per request. `failed` means the read itself did not
 * work (network, a timeout, the database having a bad moment) after a second try: that says nothing about
 * the account, and callers that decide access must not treat it as "no access".
 */
const readOwnProfile = cache(async (userId: string): Promise<{ profile: OwnProfile | null; failed: boolean }> => {
  const supabase = await createClient();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.from("profiles").select("role, full_name, phone, avatar_url, is_active").eq("id", userId).maybeSingle();
    if (!error) return { profile: (data as OwnProfile | null) ?? null, failed: false };
  }
  return { profile: null, failed: true };
});

/** Cached per request: the signed-in user + profile role, or null. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const user = await getAuthUser();
  if (!user) return null;
  const { profile } = await readOwnProfile(user.id);
  return {
    id: user.id,
    email: user.email ?? null,
    role: profile?.role ?? "customer",
    fullName: profile?.full_name ?? (user.user_metadata?.full_name as string | undefined) ?? null,
    phone: profile?.phone ?? null,
    avatarUrl: profile?.avatar_url ?? null,
  };
});

/**
 * Who may see a staff app's frame, with "could not check" kept apart from "no".
 *
 * Until 24 Dec 2026 the admin and rider layouts read the profile and `is_admin()` and treated a failed read
 * exactly like a refusal: one request to the database that timed out sent a signed-in admin or rider to the
 * login page, where they typed their password again although nothing had happened to their sign-in. Now:
 *  - `signed_out`: certainly nobody (or a guest session) in this app's cookie: the login page.
 *  - `denied`: a real account that certainly has no access to this app.
 *  - `unsure`: the sign-in or the access could not be checked just now. Render `CheckingSignIn` (it tries
 *    again by itself); never the login page.
 *  - `ok`: the frame may render. RLS and every action still check for themselves.
 */
export type StaffAccess = { state: "ok"; user: SessionUser } | { state: "denied"; user: SessionUser } | { state: "signed_out" } | { state: "unsure" };
export const getStaffAccess = cache(async (portal: "admin" | "rider"): Promise<StaffAccess> => {
  const { user: auth, certain } = await getAuthState();
  if (!auth) return certain ? { state: "signed_out" } : { state: "unsure" };
  if (auth.is_anonymous) return { state: "signed_out" };
  const { profile, failed } = await readOwnProfile(auth.id);
  if (failed) return { state: "unsure" };
  const user: SessionUser = {
    id: auth.id, email: auth.email ?? null, role: profile?.role ?? "customer",
    fullName: profile?.full_name ?? (auth.user_metadata?.full_name as string | undefined) ?? null,
    phone: profile?.phone ?? null, avatarUrl: profile?.avatar_url ?? null,
  };
  if (profile?.is_active === false) return { state: "denied", user };
  if (portal === "rider") return { state: "ok", user };
  if (user.role !== "admin" && user.role !== "super_admin") return { state: "denied", user };
  // The database's own answer, as before; a failed call is "could not check", not "not an admin".
  const supabase = await createClient();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.rpc("is_admin");
    if (!error) return data ? { state: "ok", user } : { state: "denied", user };
  }
  return { state: "unsure" };
});
