// @vitest-environment node
// #124: the migration removes the seed's DEMO rooms and keeps five default event types.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { actAs, actAsAdmin, createTestDb, USER_A } from "./setup-db";
import { findUnguardedWrites } from "./unguarded-writes";

const MIGRATION = readFileSync(
  join(__dirname, "..", "..", "supabase", "migrations", "20261210120000_remove_demo_rooms.sql"),
  "utf8",
);
const SEED = readFileSync(join(__dirname, "..", "..", "supabase", "seed.sql"), "utf8");
const DEFAULTS = ["kaitsmine", "koosolek", "loeng", "seminar", "töötuba"];

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.close();
});

const codes = async () =>
  (await db.query<{ code: string }>("select code from public.rooms order by code")).rows.map((r) => r.code);

describe("after the migrations", () => {
  it("offers the five default types to every user, with count 0, without any room", async () => {
    await actAsAdmin(db);
    expect(await codes()).toEqual([]);
    await actAs(db, USER_A);
    const { rows } = await db.query<{ event_type: string; use_count: number }>(
      "select * from public.event_type_popularity()",
    );
    await actAsAdmin(db);
    expect(rows.map((r) => [r.event_type, Number(r.use_count)])).toEqual(DEFAULTS.map((t) => [t, 0]));
  });

  it("keeps the default list valid like a room's event types", async () => {
    await actAsAdmin(db);
    await expect(
      db.exec("update public.room_sync_state set default_event_types = '{\" loeng\"}' where id"),
    ).rejects.toThrow("room_sync_state_default_event_types_valid");
  });
});

describe("on a database that holds the seed (the hosted project)", () => {
  beforeAll(async () => {
    await actAsAdmin(db);
    await db.exec(SEED);
    await db.exec(`
      insert into public.rooms (code, capacity, asio_id) values ('A-543', 30, '543'), ('DEMO-ASIO', 10, '999');
    `);
    await db.exec(MIGRATION);
  });

  it("deletes the DEMO rooms but keeps real rooms and any DEMO- code ASIO manages", async () => {
    expect(await codes()).toEqual(["A-543", "DEMO-ASIO"]);
  });

  it("can run again without changing anything", async () => {
    await db.exec(MIGRATION);
    expect(await codes()).toEqual(["A-543", "DEMO-ASIO"]);
    const { rows } = await db.query("select default_event_types from public.room_sync_state");
    expect(rows).toEqual([{ default_event_types: DEFAULTS }]);
  });
});

it("guards every UPDATE and DELETE with a WHERE", () => {
  expect(findUnguardedWrites(MIGRATION)).toEqual([]);
});
