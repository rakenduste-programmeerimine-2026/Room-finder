import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { adminRedirect, type AdminClaims } from "./admin-access";
import type { Database } from "./database.types";
import { getSupabaseEnv, hasSupabaseEnv } from "./env";

/**
 * Refreshes the Supabase auth cookies on every matched request so that
 * Server Components always see a valid (anonymous) session.
 *
 * It does NOT sign anyone in – anonymous sign-in happens lazily on the
 * client right before the first write (see ensureAnonymousSession).
 *
 * It also keeps non-admins off the admin pages (#72, `adminRedirect`). Without
 * Supabase settings nothing is redirected: the admin panel then runs on its
 * stand-in data (#73) and nothing can be written.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  if (!hasSupabaseEnv()) return response;

  const { url, publishableKey } = getSupabaseEnv();

  const supabase = createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([key, value]) =>
          response.headers.set(key, value),
        );
      },
    },
  });

  // Do not put code between createServerClient and getClaims():
  // getClaims() validates the JWT and triggers the cookie refresh.
  const { data } = await supabase.auth.getClaims();

  // Admin pages (#72): non-admins go to the sign-in page. Other paths are untouched.
  const target = adminRedirect(request.nextUrl.pathname, data?.claims as AdminClaims);
  if (target === null) return response;

  const redirect = NextResponse.redirect(new URL(target, request.url));
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  return redirect;
}
