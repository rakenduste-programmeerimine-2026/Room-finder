// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { actAs, actAsAdmin, actAsAnon, actAsService, createTestDb, USER_A } from "./setup-db";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await actAsAdmin(db);
  await db.exec("update public.room_sync_state set last_synced_at = null, last_attempt_at = null, semester_safe_until = null");
  await db.exec("delete from public.rooms");
  await actAsService(db);
});

const DAY_MS = 24 * 3_600_000;

async function claim(now: string, gapMs = DAY_MS): Promise<boolean> {
  const { rows } = await db.query<{ ok: boolean }>(
    "select public.claim_room_sync_attempt($1, $2) as ok",
    [now, gapMs],
  );
  return rows[0].ok;
}

async function state() {
  const { rows } = await db.query<{ last_synced_at: Date | null; last_attempt_at: Date | null }>(
    "select * from public.get_room_sync_state()",
  );
  return rows.map((r) => ({
    lastSyncedAt: r.last_synced_at?.toISOString() ?? null,
    lastAttemptAt: r.last_attempt_at?.toISOString() ?? null,
  }));
}

describe("room sync state", () => {
  it("starts with no sync and no attempt, in one row", async () => {
    expect(await state()).toEqual([{ lastSyncedAt: null, lastAttemptAt: null }]);
  });

  it("keeps exactly one row", async () => {
    await actAsAdmin(db);
    await expect(db.exec("insert into public.room_sync_state (id) values (false)")).rejects.toThrow(
      "room_sync_state_one_row",
    );
    await expect(db.exec("insert into public.room_sync_state default values")).rejects.toThrow(
      "room_sync_state_pkey",
    );
  });
});

describe("claim_room_sync_attempt", () => {
  it("claims at most once per gap, the gap's end included", async () => {
    expect(await claim("2026-11-29T10:00:00Z")).toBe(true);
    expect(await claim("2026-11-30T09:59:59Z")).toBe(false);
    expect(await claim("2026-11-30T10:00:00Z")).toBe(true);
    expect(await state()).toEqual([{ lastSyncedAt: null, lastAttemptAt: "2026-11-30T10:00:00.000Z" }]);
  });

  it("refuses a time before the last attempt", async () => {
    expect(await claim("2026-11-29T10:00:00Z")).toBe(true);
    expect(await claim("2026-11-28T10:00:00Z")).toBe(false);
  });

  // PGlite has one connection, so this runs the two claims one after the
  // other: it shows the second one sees the first. Real concurrency rests on
  // the single update re-checking its condition under the row lock; the
  // backend's integration test against local Supabase covers it (#53, #54).
  it("lets only one of two simultaneous claims through", async () => {
    const results = await Promise.all([claim("2026-11-29T10:00:00Z"), claim("2026-11-29T10:00:00Z")]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it.each<[string, string | null, number | null]>([
    ["no time", null, DAY_MS],
    ["no gap", "2026-11-29T10:00:00Z", null],
    ["a negative gap", "2026-11-29T10:00:00Z", -1],
  ])("rejects %s", async (_, now, gap) => {
    await expect(
      db.query("select public.claim_room_sync_attempt($1, $2)", [now, gap]),
    ).rejects.toThrow("p_now and a gap >= 0 are required");
  });
});

type Plan = {
  release?: string[];
  deactivate?: { code: string; clearAsioId: boolean }[];
  upserts?: { code: string; asioId: string; capacity: number | null; restricted: boolean; asioClass?: string | null }[];
};
const SYNCED_AT = "2026-11-29T10:00:00Z";

/** Applies a plan; missing lists are filled in, and counts is sent as the backend does. */
function apply(plan: Plan | Record<string, unknown>) {
  const full = { release: [], deactivate: [], upserts: [], counts: {}, ...plan };
  return db.query("select public.apply_room_sync($1::jsonb, $2)", [JSON.stringify(full), SYNCED_AT]);
}

/** Rows as the backend's syncedRooms() sees them, by code. */
async function syncedRooms() {
  const { rows } = await db.query<{
    code: string;
    asio_id: string | null;
    capacity: number | null;
    restricted: boolean;
    active: boolean;
  }>("select code, asio_id, capacity, restricted, active from public.rooms order by code");
  return rows;
}

async function classes() {
  const { rows } = await db.query<{ code: string; asio_class: string | null }>(
    "select code, asio_class from public.rooms order by code",
  );
  return rows;
}

async function addRoom(code: string, asioId: string | null, active = true) {
  await db.query(
    "insert into public.rooms (code, asio_id, capacity, active) values ($1, $2, 30, $3)",
    [code, asioId, active],
  );
}

const up = (code: string, asioId: string, capacity: number | null = 30, restricted = false) => ({
  code,
  asioId,
  capacity,
  restricted,
});

describe("apply_room_sync", () => {
  it("moves a renamed room's id to its new row and keeps the old row inactive", async () => {
    await addRoom("DEMO-1", "1");
    await apply({
      deactivate: [{ code: "DEMO-1", clearAsioId: true }],
      upserts: [up("DEMO-1A", "1", null, true)],
    });
    expect(await syncedRooms()).toEqual([
      { code: "DEMO-1", asio_id: null, capacity: 30, restricted: false, active: false },
      { code: "DEMO-1A", asio_id: "1", capacity: null, restricted: true, active: true },
    ]);
    expect(await state()).toEqual([{ lastSyncedAt: "2026-11-29T10:00:00.000Z", lastAttemptAt: null }]);
  });

  it("keeps an inactive room's id when told to, and adopts a row without one", async () => {
    await addRoom("DEMO-2", "2");
    await addRoom("SEED-1", null);
    await apply({ deactivate: [{ code: "DEMO-2", clearAsioId: false }], upserts: [up("SEED-1", "7", 12)] });
    expect(await syncedRooms()).toEqual([
      { code: "DEMO-2", asio_id: "2", capacity: 30, restricted: false, active: false },
      { code: "SEED-1", asio_id: "7", capacity: 12, restricted: false, active: true },
    ]);
  });

  it("swaps ids between two listed rooms after releasing them", async () => {
    await addRoom("DEMO-X", "1");
    await addRoom("DEMO-Y", "2");
    await apply({ release: ["DEMO-X", "DEMO-Y"], upserts: [up("DEMO-X", "2"), up("DEMO-Y", "1")] });
    expect((await syncedRooms()).map((r) => [r.code, r.asio_id])).toEqual([
      ["DEMO-X", "2"],
      ["DEMO-Y", "1"],
    ]);
  });

  it("reactivates a room that returns and leaves rooms the plan does not name alone", async () => {
    await addRoom("A-1", "1", false);
    await addRoom("DEMO-101", null);
    await apply({ upserts: [up("A-1", "1")] });
    expect(await syncedRooms()).toEqual([
      { code: "A-1", asio_id: "1", capacity: 30, restricted: false, active: true },
      { code: "DEMO-101", asio_id: null, capacity: 30, restricted: false, active: true },
    ]);
  });

  it("gives a new room the table's defaults for the curated fields", async () => {
    await apply({ upserts: [up("A-1", "1")] });
    const { rows } = await db.query(
      "select bookable_for_teaching, aliases, complexity, event_types from public.rooms",
    );
    expect(rows).toEqual([{ bookable_for_teaching: false, aliases: [], complexity: "other", event_types: [] }]);
  });

  it("never changes the fields the team curates", async () => {
    await actAsAdmin(db);
    await db.exec(`insert into public.rooms (code, capacity, bookable_for_teaching, aliases, complexity, event_types)
                   values ('A-1', 30, true, '{Saal}', 'google_form', '{loeng}')`);
    await actAsService(db);
    await apply({ upserts: [up("A-1", "1", 40)], deactivate: [] });
    await apply({ deactivate: [{ code: "A-1", clearAsioId: false }] });
    const { rows } = await db.query(
      "select bookable_for_teaching, aliases, complexity, event_types, capacity from public.rooms",
    );
    expect(rows).toEqual([
      { bookable_for_teaching: true, aliases: ["Saal"], complexity: "google_form", event_types: ["loeng"], capacity: 40 },
    ]);
  });

  it("stores each room's ASIO class, null included (#69)", async () => {
    await apply({ upserts: [{ ...up("A-1", "1"), asioClass: "AUD21-25" }, { ...up("B-1", "2"), asioClass: null }] });
    await apply({ upserts: [{ ...up("A-1", "1"), asioClass: "ÜLD" }] });
    expect(await classes()).toEqual([
      { code: "A-1", asio_class: "ÜLD" },
      { code: "B-1", asio_class: null },
    ]);
  });

  it("keeps the stored class when an upsert has no asioClass, and clears it on null (#69)", async () => {
    await apply({ upserts: [{ ...up("A-1", "1"), asioClass: "SPE" }, { ...up("B-1", "2"), asioClass: "RAK" }] });
    await apply({ upserts: [up("A-1", "1", 40), { ...up("B-1", "2"), asioClass: null }, up("C-1", "3")] });
    expect(await classes()).toEqual([
      { code: "A-1", asio_class: "SPE" },
      { code: "B-1", asio_class: null },
      { code: "C-1", asio_class: null },
    ]);
  });

  it("leaves the class of rooms the plan does not name alone (#69)", async () => {
    await actAsAdmin(db);
    await db.exec("insert into public.rooms (code, capacity, asio_class) values ('DEMO-101', 30, 'NOU')");
    await actAsService(db);
    await apply({ upserts: [{ ...up("A-1", "1"), asioClass: "ARV" }] });
    expect(await classes()).toEqual([
      { code: "A-1", asio_class: "ARV" },
      { code: "DEMO-101", asio_class: "NOU" },
    ]);
  });

  it("rolls the whole sync back when a row cannot be written", async () => {
    await addRoom("A-1", "1");
    await expect(apply({ deactivate: [{ code: "A-1", clearAsioId: false }], upserts: [up("B-1", "1")] })).rejects.toThrow(
      "rooms_asio_id_unique",
    );
    expect(await syncedRooms()).toEqual([
      { code: "A-1", asio_id: "1", capacity: 30, restricted: false, active: true },
    ]);
    expect(await state()).toEqual([{ lastSyncedAt: null, lastAttemptAt: null }]);
  });

  // Sent as is: the plan's shape itself is wrong.
  it.each<[string, unknown, string | null]>([
    ["no time", { release: [], deactivate: [], upserts: [] }, null],
    ["a plan that is not an object", [], SYNCED_AT],
    ["a missing list", { release: [], deactivate: [] }, SYNCED_AT],
  ])("rejects %s", async (_, plan, syncedAt) => {
    await expect(
      db.query("select public.apply_room_sync($1::jsonb, $2)", [JSON.stringify(plan), syncedAt]),
    ).rejects.toThrow("invalid plan or time");
  });

  // The missing lists are filled in: one item is wrong.
  it.each<[string, Record<string, unknown>, string]>([
    ["a release that is not a code", { release: [1] }, "invalid plan item"],
    ["a deactivation without clearAsioId", { deactivate: [{ code: "A-1" }] }, "invalid plan item"],
    ["an upsert without an ASIO id", { upserts: [{ code: "A-1", capacity: 1, restricted: false }] }, "invalid plan item"],
    ["an upsert with a text capacity", { upserts: [{ ...up("A-1", "1"), capacity: "1" }] }, "invalid plan item"],
    ["a code twice", { upserts: [up("A-1", "1"), up("A-1", "2")] }, "appears twice"],
    ["an ASIO id twice", { upserts: [up("A-1", "1"), up("B-1", "1")] }, "appears twice"],
    ["capacity 0", { upserts: [up("A-1", "1", 0)] }, "rooms_capacity_positive"],
    ["a class that is not text", { upserts: [{ ...up("A-1", "1"), asioClass: 1 }] }, "invalid plan item"],
    ["an empty class", { upserts: [{ ...up("A-1", "1"), asioClass: "" }] }, "rooms_asio_class_format"],
    ["a class with spaces around it", { upserts: [{ ...up("A-1", "1"), asioClass: " ARV" }] }, "rooms_asio_class_format"],
    ["a class of 33 characters", { upserts: [{ ...up("A-1", "1"), asioClass: "A".repeat(33) }] }, "rooms_asio_class_format"],
  ])("rejects %s", async (_, plan, error) => {
    await expect(apply(plan)).rejects.toThrow(error);
  });
});

describe("room sync privileges", () => {
  it.each<[string, (db: PGlite) => Promise<void>]>([
    ["a signed-in user", (d) => actAs(d, USER_A)],
    ["anon", (d) => actAsAnon(d)],
  ])("gives %s no access", async (_, become) => {
    await become(db);
    for (const sql of [
      "select * from public.room_sync_state",
      "update public.room_sync_state set last_synced_at = now()",
      "select public.claim_room_sync_attempt(now(), 0)",
      "select * from public.get_room_sync_state()",
      `select public.apply_room_sync('{"release": [], "deactivate": [], "upserts": []}', now())`,
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow("permission denied");
    }
  });

  // #67 replaced apply_room_sync with "create or replace"; it must keep these.
  it("runs the functions as their owner with an empty search_path", async () => {
    await actAsAdmin(db);
    const { rows } = await db.query<{ name: string; definer: boolean; config: string[] }>(
      `select p.proname as name, p.prosecdef as definer, p.proconfig as config
       from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and p.proname in ('apply_room_sync', 'claim_room_sync_attempt', 'get_room_sync_state')
       order by 1`,
    );
    expect(rows).toEqual(
      ["apply_room_sync", "claim_room_sync_attempt", "get_room_sync_state"].map((name) => ({
        name,
        definer: true,
        config: ['search_path=""'],
      })),
    );
  });
});
