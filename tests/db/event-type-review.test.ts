// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { actAs, actAsAdmin, actAsAnon, actAsEmailUser, actAsService, createTestDb, USER_A, USER_B } from "./setup-db";

// #87: a type used by 2+ owners is shared only after an admin approves it.

const USER_C = "00000000-0000-4000-8000-00000000000c";
const ADMIN = "00000000-0000-4000-8000-0000000000ad";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await db.query("insert into auth.users (id) values ($1), ($2)", [USER_C, ADMIN]);
});

afterAll(async () => {
  await db?.close();
});

const WINDOWS = JSON.stringify([
  {
    source: "tool",
    start: "2026-11-30T22:00:00Z",
    end: "2026-12-01T22:00:00Z",
    days: [
      {
        start: "2026-11-30T22:00:00Z",
        end: "2026-12-01T22:00:00Z",
        ranges: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T12:00:00Z" }],
      },
    ],
  },
]);

async function addSearches(owner: string, ...eventTypes: string[]) {
  for (const eventType of eventTypes) {
    await db.query(
      `insert into public.searches (owner_id, event_type, duration_minutes, room_items, time_windows)
       values ($1, $2, 60, '[{"room_code": "A-543"}]', $3::jsonb)`,
      [owner, eventType, WINDOWS],
    );
  }
}

beforeEach(async () => {
  await actAsAdmin(db);
  await db.exec(`
    delete from public.searches;
    delete from public.rooms;
    update public.room_sync_state
      set approved_event_types = '{}', rejected_event_types = '{}', default_event_types = '{}' where id;
    insert into public.rooms (code, capacity, event_types) values ('A-543', 30, '{Seminar}');
  `);
  await addSearches(USER_A, "Töötuba", "Töötuba", "Häkaton", "seminar", "Mälumäng", "Mälumäng");
  await addSearches(USER_B, "töötuba", "Häkaton", "Seminar");
  await addSearches(USER_C, "Häkaton");
});

const asAdmin = () => actAsEmailUser(db, ADMIN, { role: "admin" });

async function queue() {
  await asAdmin();
  const { rows } = await db.query<{ event_type: string; user_count: number }>(
    "select * from public.event_type_review_queue()",
  );
  return rows.map((r) => [r.event_type, Number(r.user_count)]);
}

async function decide(eventType: string, decision: string) {
  const { rows } = await db.query<{ ok: boolean }>("select public.decide_event_type($1, $2) as ok", [eventType, decision]);
  return rows[0].ok;
}

async function undo(eventType: string) {
  const { rows } = await db.query<{ ok: boolean }>("select public.undo_event_type_decision($1) as ok", [eventType]);
  return rows[0].ok;
}

async function sharedWith(user: string) {
  await actAs(db, user);
  const { rows } = await db.query<{ event_type: string }>("select event_type from public.event_type_popularity()");
  return rows.map((r) => r.event_type);
}

describe("event_type_review_queue()", () => {
  it("lists types used by 2+ owners, not seeded, most users first, with the most used spelling", async () => {
    expect(await queue()).toEqual([
      ["Häkaton", 3],
      ["Töötuba", 2],
    ]);
  });

  it("never lists a default type (#124), in any spelling", async () => {
    await actAsAdmin(db);
    await db.exec("update public.room_sync_state set default_event_types = '{töötuba}' where id");
    expect(await queue()).toEqual([["Häkaton", 3]]);
    await asAdmin();
    expect(await decide("Töötuba", "approved")).toBe(false);
  });

  it("returns only the aggregate columns event_type and user_count", async () => {
    await asAdmin();
    const { fields } = await db.query("select * from public.event_type_review_queue()");
    expect(fields.map((f) => f.name)).toEqual(["event_type", "user_count"]);
  });
});

describe("before an admin decides", () => {
  it("shares a queued type only with the users who used it", async () => {
    expect(await sharedWith(USER_A)).toContain("Töötuba");
    expect(await sharedWith(USER_B)).toContain("Töötuba"); // the most used spelling
    expect(await sharedWith(USER_C)).not.toContain("Töötuba");
  });
});

describe("decide_event_type()", () => {
  it("shares an approved type with everyone, matching any spelling, and takes it out of the queue", async () => {
    await asAdmin();
    expect(await decide(" TÖÖTUBA ", "approved")).toBe(true);
    expect(await queue()).toEqual([["Häkaton", 3]]);
    expect(await sharedWith(USER_C)).toContain("Töötuba");
    await asAdmin();
    expect(await decide("Töötuba", "approved")).toBe(false);
  });

  it("never shares a rejected type, and takes it out of the queue", async () => {
    await asAdmin();
    expect(await decide("Häkaton", "rejected")).toBe(true);
    expect(await queue()).toEqual([["Töötuba", 2]]);
    expect(await sharedWith(USER_C)).toContain("Häkaton"); // C used it: own types stay visible
    expect(await sharedWith(ADMIN)).not.toContain("Häkaton"); // a user who never used it
  });

  it.each([
    ["used by one owner", "Mälumäng"],
    ["seeded", "Seminar"],
    ["unknown", "Puudub"],
  ])("refuses a type %s", async (_, eventType) => {
    await asAdmin();
    expect(await decide(eventType, "approved")).toBe(false);
    await actAsAdmin(db);
    const { rows } = await db.query("select approved_event_types from public.room_sync_state");
    expect(rows).toEqual([{ approved_event_types: [] }]);
  });

  it("refuses a decision other than approved or rejected", async () => {
    await asAdmin();
    await expect(decide("Töötuba", "maybe")).rejects.toThrow("approved or rejected");
  });
});

describe("undo_event_type_decision()", () => {
  it("takes an approval back: the type is no longer shared and is queued again", async () => {
    await asAdmin();
    await decide("Töötuba", "approved");
    expect(await undo("töötuba")).toBe(true);
    expect(await sharedWith(USER_C)).not.toContain("Töötuba");
    expect(await queue()).toContainEqual(["Töötuba", 2]);
    await asAdmin();
    expect(await undo("Töötuba")).toBe(false);
  });

  it("takes a rejection back", async () => {
    await asAdmin();
    await decide("Häkaton", "rejected");
    const { rows } = await db.query("select * from public.event_type_decisions()");
    expect(rows).toEqual([{ event_type: "häkaton", decision: "rejected" }]);
    expect(await undo("Häkaton")).toBe(true);
    expect(await queue()).toContainEqual(["Häkaton", 3]);
  });
});

describe("only admins", () => {
  const notAdmins: [string, () => Promise<void>][] = [
    ["anon", () => actAsAnon(db)],
    ["an anonymous user", () => actAs(db, USER_A)],
    ["an email user without the admin role", () => actAsEmailUser(db, USER_B)],
    ["the service role", () => actAsService(db)],
  ];
  const calls: [string, () => Promise<unknown>][] = [
    ["read the queue", () => db.query("select * from public.event_type_review_queue()")],
    ["read the decisions", () => db.query("select * from public.event_type_decisions()")],
    ["approve", () => decide("Töötuba", "approved")],
    ["reject", () => decide("Töötuba", "rejected")],
    ["undo", () => undo("Töötuba")],
  ];

  beforeEach(async () => {
    await asAdmin();
    await decide("Häkaton", "approved"); // a decision to try to undo
  });

  it.each(notAdmins.flatMap(([who, become]) => calls.map(([what, call]) => [who, what, become, call] as const)))(
    "%s cannot %s",
    async (_, __, become, call) => {
      await become();
      await expect(call()).rejects.toThrow(/admins only|permission denied/);
      await actAsAdmin(db);
      const { rows } = await db.query("select approved_event_types, rejected_event_types from public.room_sync_state");
      expect(rows).toEqual([{ approved_event_types: ["häkaton"], rejected_event_types: [] }]);
    },
  );

  it("keeps the decisions from clients' direct reads and writes", async () => {
    await actAs(db, USER_A);
    await expect(db.query("select approved_event_types from public.room_sync_state")).rejects.toThrow("permission denied");
    await expect(
      db.query("update public.room_sync_state set approved_event_types = '{töötuba}' where id"),
    ).rejects.toThrow("permission denied");
  });

  it.each(["event_type_review_queue()", "decide_event_type(text,text)", "undo_event_type_decision(text)", "event_type_decisions()"])(
    "%s is a security definer with an empty search_path, not executable by PUBLIC or anon",
    async (fn) => {
      const { rows } = await db.query(
        `select p.prosecdef as definer, p.proconfig as config,
                has_function_privilege('anon', p.oid, 'execute') as anon,
                has_function_privilege('authenticated', p.oid, 'execute') as authenticated
         from pg_proc p where p.oid = $1::regprocedure`,
        [`public.${fn}`],
      );
      expect(rows).toEqual([{ definer: true, config: ['search_path=""'], anon: false, authenticated: true }]);
    },
  );
});
