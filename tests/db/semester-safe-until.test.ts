// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { actAs, actAsAdmin, actAsAnon, actAsService, createTestDb, USER_A } from "./setup-db";

// #82: the admin-set start of the next-semester warning, in room_sync_state.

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

async function read(): Promise<string | null> {
  const { rows } = await db.query<{ v: Date | null }>("select public.get_semester_safe_until() as v");
  return rows[0].v?.toISOString() ?? null;
}

const set = (value: string | null) =>
  db.query("update public.room_sync_state set semester_safe_until = $1 where id", [value]);

const roles: [string, (d: PGlite) => Promise<void>][] = [
  ["anon", (d) => actAsAnon(d)],
  ["a signed-in user", (d) => actAs(d, USER_A)],
  ["the service role", (d) => actAsService(d)],
];

describe("get_semester_safe_until", () => {
  it.each(roles)("answers null to %s while it is not set", async (_, become) => {
    await become(db);
    expect(await read()).toBeNull();
  });

  it.each(roles)("answers the stored instant to %s", async (_, become) => {
    await set("2027-01-31T22:00:00Z"); // 1 Feb 2027, Tallinn midnight
    await become(db);
    expect(await read()).toBe("2027-01-31T22:00:00.000Z");
  });

  it("runs as its owner with an empty search_path", async () => {
    const { rows } = await db.query<{ definer: boolean; config: string[] }>(
      `select p.prosecdef as definer, p.proconfig as config from pg_proc p
       where p.oid = 'public.get_semester_safe_until()'::regprocedure`,
    );
    expect(rows).toEqual([{ definer: true, config: ['search_path=""'] }]);
  });
});

describe("writing semester_safe_until", () => {
  it("lets the service role set it, across a DST change, and clear it", async () => {
    await actAsService(db);
    await set("2027-08-31T21:00:00Z"); // 1 Sep 2027, Tallinn summer time
    expect(await read()).toBe("2027-08-31T21:00:00.000Z");
    await set(null);
    expect(await read()).toBeNull();
  });

  it.each(roles.slice(0, 2))("refuses %s", async (_, become) => {
    await become(db);
    await expect(set("2027-01-31T22:00:00Z")).rejects.toThrow("permission denied");
    await expect(db.query("select semester_safe_until from public.room_sync_state")).rejects.toThrow(
      "permission denied",
    );
    await actAsAdmin(db);
    expect(await read()).toBeNull();
  });
});
