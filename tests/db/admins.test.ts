// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { actAs, actAsAdmin, actAsAnon, actAsEmailUser, actAsService, createTestDb, USER_A, USER_B } from "./setup-db";

// #72: an admin is an email user whose app_metadata has role = admin.

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await actAsAdmin(db);
  await db.exec("update public.room_sync_state set semester_safe_until = null where id");
});

const isAdmin = async () => (await db.query<{ v: boolean }>("select public.is_admin() as v")).rows[0].v;

const asAdmin = (d: PGlite) => actAsEmailUser(d, USER_A, { role: "admin" });

const notAdmins: [string, (d: PGlite) => Promise<void>][] = [
  ["anon", (d) => actAsAnon(d)],
  ["an anonymous user", (d) => actAs(d, USER_A)],
  ["an email user without a role", (d) => actAsEmailUser(d, USER_B)],
  ["an email user with another role", (d) => actAsEmailUser(d, USER_B, { role: "editor" })],
  ["a user who put role = admin in their own user_metadata", (d) => actAsEmailUser(d, USER_B, {}, { role: "admin" })],
  ["the service role", (d) => actAsService(d)],
  [
    "an anonymous user whose app_metadata says admin",
    async (d) => {
      await d.exec("reset role");
      await d.query("select set_config('request.jwt.claims', $1, false)", [
        JSON.stringify({ sub: USER_B, role: "authenticated", is_anonymous: true, app_metadata: { role: "admin" } }),
      ]);
      await d.exec("set role authenticated");
    },
  ],
];

describe("is_admin()", () => {
  it("is true for an email user with app_metadata.role = admin", async () => {
    await asAdmin(db);
    expect(await isAdmin()).toBe(true);
  });

  it.each(notAdmins)("is false for %s", async (_, become) => {
    await become(db);
    expect(await isAdmin()).toBe(false);
  });

  it("is a stable security definer with an empty search_path", async () => {
    const { rows } = await db.query(
      `select p.prosecdef as definer, p.provolatile as volatility, p.proconfig as config
       from pg_proc p where p.oid = 'public.is_admin()'::regprocedure`,
    );
    expect(rows).toEqual([{ definer: true, volatility: "s", config: ['search_path=""'] }]);
  });
});

describe("granting the admin role", () => {
  it("is refused to a signed-in user, also for themselves", async () => {
    await actAs(db, USER_B);
    await expect(
      db.query(
        `update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' where id = $1`,
        [USER_B],
      ),
    ).rejects.toThrow("permission denied");
    await actAsAdmin(db);
    const { rows } = await db.query("select raw_app_meta_data from auth.users where id = $1", [USER_B]);
    expect(rows).toEqual([{ raw_app_meta_data: {} }]);
  });
});

describe("set_semester_safe_until()", () => {
  const read = async () => {
    await actAsAdmin(db);
    const { rows } = await db.query<{ v: Date | null }>("select public.get_semester_safe_until() as v");
    return rows[0].v?.toISOString() ?? null;
  };
  const set = (value: string | null) => db.query("select public.set_semester_safe_until($1)", [value]);

  it("lets an admin set and clear it", async () => {
    await asAdmin(db);
    await set("2027-01-31T22:00:00Z");
    expect(await read()).toBe("2027-01-31T22:00:00.000Z");
    await asAdmin(db);
    await set(null);
    expect(await read()).toBeNull();
  });

  it.each(notAdmins.filter(([name]) => name !== "anon" && name !== "the service role"))(
    "refuses %s",
    async (_, become) => {
      await become(db);
      await expect(set("2027-01-31T22:00:00Z")).rejects.toThrow("admins only");
      expect(await read()).toBeNull();
    },
  );

  it.each([
    ["anon", (d: PGlite) => actAsAnon(d)],
    ["the service role", (d: PGlite) => actAsService(d)],
  ])("refuses %s", async (_, become) => {
    await become(db);
    await expect(set("2027-01-31T22:00:00Z")).rejects.toThrow(/permission denied|admins only/);
    expect(await read()).toBeNull();
  });
});
