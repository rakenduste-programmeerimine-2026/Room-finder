// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminRedirect, isAdminClaims, type AdminClaims } from "./admin-access";

let claims: AdminClaims = null;

vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, options: { cookies: { setAll: (c: unknown[], h: object) => void } }) => ({
    auth: {
      getClaims: async () => {
        // A refreshed session writes its cookies, as the real client does.
        options.cookies.setAll([{ name: "sb-test-auth-token", value: "refreshed", options: {} }], {});
        return { data: claims ? { claims } : null, error: null };
      },
    },
  }),
}));

const { updateSession } = await import("./proxy");

const ADMIN = { sub: "a", is_anonymous: false, app_metadata: { role: "admin" } };
const EMAIL_USER = { sub: "b", is_anonymous: false, app_metadata: {} };
const ANONYMOUS = { sub: "c", is_anonymous: true, app_metadata: {} };

const visit = (path: string) => updateSession(new NextRequest(new URL(path, "http://localhost:3000")));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  claims = null;
});

describe("updateSession on admin pages", () => {
  it.each<[string, AdminClaims]>([
    ["no session", null],
    ["an anonymous user", ANONYMOUS],
    ["an email user without the admin role", EMAIL_USER],
  ])("sends %s from /admin to the sign-in page, keeping the refreshed cookies", async (_, who) => {
    claims = who;
    for (const path of ["/admin", "/admin/rooms"]) {
      const response = await visit(path);
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("http://localhost:3000/admin/login");
      expect(response.cookies.get("sb-test-auth-token")?.value).toBe("refreshed");
    }
  });

  it("lets an admin open /admin", async () => {
    claims = ADMIN;
    const response = await visit("/admin");
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("sends a signed-in admin from the sign-in page to /admin", async () => {
    claims = ADMIN;
    expect((await visit("/admin/login")).headers.get("location")).toBe("http://localhost:3000/admin");
  });

  it.each<[string, AdminClaims]>([
    ["no session", null],
    ["an anonymous user", ANONYMOUS],
  ])("shows the sign-in page to %s", async (_, who) => {
    claims = who;
    expect((await visit("/admin/login")).headers.get("location")).toBeNull();
  });

  it.each(["/", "/administrator", "/api/semester"])("does not redirect %s, whoever asks", async (path) => {
    for (const who of [null, ANONYMOUS, EMAIL_USER, ADMIN]) {
      claims = who;
      expect((await visit(path)).headers.get("location")).toBeNull();
    }
  });

  it("does not redirect without Supabase settings, so the panel's stand-in still opens", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect((await visit("/admin")).headers.get("location")).toBeNull();
  });
});

describe("isAdminClaims", () => {
  it.each<[string, AdminClaims, boolean]>([
    ["admin", ADMIN, true],
    ["anonymous with admin app_metadata", { ...ADMIN, is_anonymous: true }, false],
    ["role in user_metadata only", { sub: "d", is_anonymous: false, user_metadata: { role: "admin" } } as AdminClaims, false],
    ["other role", { ...ADMIN, app_metadata: { role: "Admin" } }, false],
    ["no app_metadata", { sub: "e" } as AdminClaims, false],
    ["null", null, false],
  ])("%s → %s", (_, input, expected) => {
    expect(isAdminClaims(input)).toBe(expected);
  });

  it("adminRedirect leaves non-admin paths alone", () => {
    expect(adminRedirect("/admins", null)).toBeNull();
    expect(adminRedirect("/admin/login/x", ADMIN)).toBe("/admin");
  });
});
