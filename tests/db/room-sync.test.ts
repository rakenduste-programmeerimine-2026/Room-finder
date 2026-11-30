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
  await db.exec("update public.room_sync_state set last_synced_at = null, last_attempt_at = null");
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
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow("permission denied");
    }
  });
});
