import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Makes sure the browser has a Supabase session without asking the user to
 * create an account: reuses the existing session or signs in anonymously.
 *
 * The room catalogue and event types need a session too, so the app calls it
 * when they are first read, as the form loads (#40 Decisions: "Cookie session
 * on page load"). The session lives in a cookie, so a returning browser keeps
 * its user; only browsers that run the page create one, and Supabase limits
 * anonymous sign-ins per IP (supabase/config.toml).
 *
 * @returns the (anonymous) user id, used as the owner of the saved data
 */
export async function ensureAnonymousSession(
  supabase: Pick<SupabaseClient, "auth">,
): Promise<string> {
  const { data: claimsData } = await supabase.auth.getClaims();
  const existingUserId = claimsData?.claims?.sub;
  if (existingUserId) return existingUserId;

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) {
    throw new Error(
      `Anonymous sign-in failed: ${error?.message ?? "no user returned"}`,
    );
  }
  return data.user.id;
}
