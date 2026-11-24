import { isAuthApiError, isAuthRetryableFetchError } from "@supabase/supabase-js";

/**
 * A failure that says nothing about the session itself: the network, a timeout, the Auth service having a
 * bad moment (5xx, rate limit). The cookies are still there and may be perfectly good, so the person is
 * neither signed in nor signed out as far as this request can tell, and nothing may be decided from it:
 * no guest session started over it, no "you are signed out" told to the browser, no bounce to a sign-in page.
 */
export function isTransientAuthError(error: unknown): boolean {
  if (!error) return false;
  if (isAuthRetryableFetchError(error)) return true;
  if (isAuthApiError(error)) return error.status >= 500 || error.status === 429;
  return false;
}
