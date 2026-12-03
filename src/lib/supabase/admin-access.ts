/**
 * Who may open the admin pages (#72). The database decides with `is_admin()`
 * on every write; this only steers the browser, from the same JWT claims.
 */

export const ADMIN_PATH = "/admin";
export const ADMIN_LOGIN_PATH = "/admin/login";

/** The JWT claims this check reads, as `auth.getClaims()` returns them. */
export type AdminClaims = {
  is_anonymous?: unknown;
  app_metadata?: { role?: unknown } | null;
} | null | undefined;

/** Same rule as `public.is_admin()`: app_metadata.role = admin, never an anonymous user. */
export function isAdminClaims(claims: AdminClaims): boolean {
  return Boolean(claims) && claims!.is_anonymous !== true && claims!.app_metadata?.role === "admin";
}

const isUnder = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/**
 * Where the proxy sends this request, or null to let it through: a non-admin on
 * an admin page goes to the sign-in page, and a signed-in admin there goes to
 * the panel.
 */
export function adminRedirect(pathname: string, claims: AdminClaims): string | null {
  const admin = isAdminClaims(claims);
  if (isUnder(pathname, ADMIN_LOGIN_PATH)) return admin ? ADMIN_PATH : null;
  if (isUnder(pathname, ADMIN_PATH)) return admin ? null : ADMIN_LOGIN_PATH;
  return null;
}
