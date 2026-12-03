// @vitest-environment node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Complexity } from "@/lib/matching/types";
import { DEFAULT_CLASS_RULES, type ClassRule } from "@/lib/rooms/classes";
import { effectiveRoom, type StoredRoom } from "@/lib/rooms/effective";
import { actAs, actAsAdmin, actAsAnon, actAsEmailUser, actAsService, createTestDb, USER_A, USER_B } from "./setup-db";

// #69: room_class_rules, the per-room overrides and rooms_effective, which must
// give the same answers as effectiveRoom (src/lib/rooms/effective.ts, #74).

const MIGRATION = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "supabase", "migrations", "20261202150000_create_room_class_rules.sql");
const SEED = /insert into public\.room_class_rules \(asio_class, complexity, restricted, synced\) values[\s\S]*?do nothing;/.exec(
  readFileSync(MIGRATION, "utf8"),
)![0];

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await actAsAdmin(db);
  await db.exec("delete from public.rooms where true");
  await db.exec("delete from public.room_class_rules where true");
  await db.exec(SEED);
});

const asAdmin = (d: PGlite) => actAsEmailUser(d, USER_A, { role: "admin" });
const notAdmins: [string, (d: PGlite) => Promise<void>][] = [
  ["an anonymous user", (d) => actAs(d, USER_B)],
  ["an email user without a role", (d) => actAsEmailUser(d, USER_B)],
];

type RuleRow = { asio_class: string; complexity: Complexity | null; restricted: boolean; synced: boolean };

async function rules(): Promise<Record<string, ClassRule>> {
  const { rows } = await db.query<RuleRow>("select asio_class, complexity, restricted, synced from public.room_class_rules");
  return Object.fromEntries(rows.map((r) => [r.asio_class, { complexity: r.complexity, restricted: r.restricted, synced: r.synced }]));
}

describe("room_class_rules seed", () => {
  it("holds #68's defaults, the same as DEFAULT_CLASS_RULES, and every AUD class without a rule", async () => {
    const seeded = await rules();
    expect(Object.keys(seeded)).toHaveLength(14);
    for (const [name, rule] of Object.entries(DEFAULT_CLASS_RULES)) expect(seeded[name]).toEqual(rule);
    for (const name of ["AUD10-20", "AUD21-25", "AUD26-30", "AUD31-40", "AUD41-50", "AUD51-70", "AUD71-100", "AUDyle100"]) {
      expect(seeded[name]).toEqual({ complexity: null, restricted: false, synced: true });
    }
  });

  it("is idempotent and keeps a changed rule", async () => {
    await db.exec("update public.room_class_rules set synced = true where asio_class = 'VÄLIS'");
    await db.exec(SEED);
    await db.exec(SEED);
    const after = await rules();
    expect(Object.keys(after)).toHaveLength(14);
    expect(after["VÄLIS"].synced).toBe(true);
  });
});

describe("room_class_rules constraints", () => {
  it.each([
    ["an empty class", "insert into public.room_class_rules (asio_class) values ('')", "room_class_rules_asio_class_format"],
    ["an untrimmed class", "insert into public.room_class_rules (asio_class) values (' ARV2')", "room_class_rules_asio_class_format"],
    ["a 33-character class", `insert into public.room_class_rules (asio_class) values ('${"A".repeat(33)}')`, "room_class_rules_asio_class_format"],
    ["a duplicate class", "insert into public.room_class_rules (asio_class) values ('ARV')", "room_class_rules_pkey"],
    ["an unknown complexity", "update public.room_class_rules set complexity = 'easy' where asio_class = 'ARV'", "invalid input value"],
    ["a null restricted", "update public.room_class_rules set restricted = null where asio_class = 'ARV'", "restricted"],
    ["a null synced", "update public.room_class_rules set synced = null where asio_class = 'ARV'", "synced"],
  ])("rejects %s", async (_, sql, message) => {
    await expect(db.exec(sql)).rejects.toThrow(message);
  });

  it("accepts a 32-character class with the defaults", async () => {
    await db.exec(`insert into public.room_class_rules (asio_class) values ('${"A".repeat(32)}')`);
    expect((await rules())["A".repeat(32)]).toEqual({ complexity: null, restricted: false, synced: true });
  });

  it.each([
    ["0", "rooms_capacity_override_positive"],
    ["-1", "rooms_capacity_override_positive"],
  ])("rejects a capacity override of %s", async (value, message) => {
    await expect(
      db.exec(`insert into public.rooms (code, capacity_override) values ('X-1', ${value})`),
    ).rejects.toThrow(message);
  });

  it("accepts a capacity override of 1 and an unknown complexity override is refused", async () => {
    await db.exec("insert into public.rooms (code, capacity_override) values ('X-1', 1)");
    await expect(db.exec("update public.rooms set complexity_override = 'easy' where code = 'X-1'")).rejects.toThrow(
      "invalid input value",
    );
  });
});

describe("rooms_effective gives the same answers as effectiveRoom", () => {
  type Row = {
    code: string;
    asio_class: string | null;
    asio_restricted: boolean | null;
    restricted: boolean;
    active: boolean;
    complexity: Complexity;
    complexity_override: Complexity | null;
    restricted_override: boolean | null;
  };

  // Equivalence classes: a class with a complexity and restriction (ARV), one that sets nothing
  // (AUD10-20), one not synced (VÄLIS), one without a rule (NEW) and no class; ASIO's own "*"
  // true, false or not stored yet (then the stored restricted stands in); every override.
  const stored: Row[] = [];
  for (const asio_class of ["ARV", "AUD10-20", "VÄLIS", "NEW", null])
    for (const asio_restricted of [null, false, true])
      for (const restricted of [false, true])
        for (const active of [true, false])
          for (const complexity_override of [null, "other"] as const)
            for (const restricted_override of [null, false, true])
              stored.push({
                code: `R-${stored.length}`,
                asio_class,
                asio_restricted,
                restricted,
                active,
                complexity: "google_form",
                complexity_override,
                restricted_override,
              });

  const toStored = (r: Row): StoredRoom => ({
    asioClass: r.asio_class,
    ownRestricted: r.asio_restricted ?? r.restricted,
    active: r.active,
    handComplexity: r.complexity,
    complexityOverride: r.complexity_override,
    restrictedOverride: r.restricted_override,
  });

  async function compare() {
    const current = await rules();
    await actAs(db, USER_A);
    const { rows } = await db.query<{ code: string; complexity: Complexity; restricted: boolean; active: boolean }>(
      "select code, complexity, restricted, active from public.rooms_effective",
    );
    await actAsAdmin(db);
    const byCode = new Map(rows.map((r) => [r.code, r]));
    expect(rows).toHaveLength(stored.length);
    for (const room of stored) {
      const { code, ...view } = byCode.get(room.code)!;
      expect({ code, ...view }).toEqual({ code, ...effectiveRoom(toStored(room), current) });
    }
  }

  beforeEach(async () => {
    await db.query(
      `insert into public.rooms (code, asio_class, asio_restricted, restricted, active, complexity, complexity_override, restricted_override)
       select * from jsonb_to_recordset($1::jsonb) as x(code text, asio_class text, asio_restricted boolean, restricted boolean,
         active boolean, complexity public.room_acquisition_complexity, complexity_override public.room_acquisition_complexity,
         restricted_override boolean)`,
      [JSON.stringify(stored)],
    );
  });

  it(`for all ${stored.length} combinations`, compare);

  it("follows a changed rule at once, with the rooms unchanged", async () => {
    await db.exec(
      "update public.room_class_rules set synced = true, complexity = 'other', restricted = false where asio_class = 'VÄLIS'",
    );
    await db.exec("update public.room_class_rules set complexity = null, restricted = false where asio_class = 'ARV'");
    await compare();
  });

  it("lets ASIO's stored own \"*\" beat the restricted the sync wrote before", async () => {
    await actAs(db, USER_A);
    const { rows } = await db.query<{ restricted: boolean; own_restricted: boolean }>(
      "select restricted, own_restricted from public.rooms_effective where code = $1",
      [stored.find((r) => r.asio_class === "AUD10-20" && r.asio_restricted === false && r.restricted && r.restricted_override === null)!.code],
    );
    expect(rows).toEqual([{ restricted: false, own_restricted: false }]);
  });
});

describe("rooms_effective capacity", () => {
  it.each([
    [30, null, 30],
    [30, 45, 45],
    [null, 12, 12],
    [null, null, null],
  ])("ASIO %s, override %s → %s", async (asio, override, capacity) => {
    await db.query("insert into public.rooms (code, capacity, capacity_override) values ('C-1', $1, $2)", [asio, override]);
    await actAs(db, USER_A);
    const { rows } = await db.query("select capacity, asio_capacity, capacity_override from public.rooms_effective");
    expect(rows).toEqual([{ capacity, asio_capacity: asio, capacity_override: override }]);
  });
});

describe("who reads and writes", () => {
  beforeEach(async () => {
    await db.exec("insert into public.rooms (code, capacity, asio_class) values ('A-1', 30, 'ARV')");
  });

  it("lets every signed-in user read the rules and the view", async () => {
    await actAs(db, USER_B);
    expect((await db.query("select * from public.room_class_rules")).rows).toHaveLength(14);
    expect((await db.query("select * from public.rooms_effective")).rows).toHaveLength(1);
  });

  it("lets a visitor without a session read neither", async () => {
    await actAsAnon(db);
    await expect(db.query("select * from public.room_class_rules")).rejects.toThrow("permission denied");
    await expect(db.query("select * from public.rooms_effective")).rejects.toThrow("permission denied");
  });

  it("lets an admin update a rule but not add or delete one", async () => {
    await asAdmin(db);
    const { rows } = await db.query("update public.room_class_rules set synced = true where asio_class = 'VÄLIS' returning asio_class");
    expect(rows).toHaveLength(1);
    await expect(db.exec("insert into public.room_class_rules (asio_class) values ('NEW')")).rejects.toThrow("permission denied");
    await expect(db.exec("delete from public.room_class_rules where asio_class = 'ARV'")).rejects.toThrow("permission denied");
    await actAsAdmin(db);
    expect((await rules())["VÄLIS"].synced).toBe(true);
  });

  it.each(notAdmins)("does not let %s change a rule", async (_, become) => {
    await become(db);
    const { rows } = await db.query("update public.room_class_rules set synced = true where asio_class = 'VÄLIS' returning asio_class");
    expect(rows).toHaveLength(0);
    await actAsAdmin(db);
    expect((await rules())["VÄLIS"].synced).toBe(false);
  });

  it("lets an admin set and clear the overrides and the capacity", async () => {
    await asAdmin(db);
    const set = await db.query<{ ok: boolean }>("select public.set_room_overrides('A-1', 'other', false) as ok");
    const cap = await db.query<{ ok: boolean }>("select public.set_room_capacity('A-1', 45) as ok");
    expect([set.rows[0].ok, cap.rows[0].ok]).toEqual([true, true]);
    let view = await db.query("select complexity, restricted, capacity from public.rooms_effective");
    expect(view.rows).toEqual([{ complexity: "other", restricted: false, capacity: 45 }]);

    await db.query("select public.set_room_overrides('A-1', null, null), public.set_room_capacity('A-1', null)");
    view = await db.query("select complexity, restricted, capacity from public.rooms_effective");
    expect(view.rows).toEqual([{ complexity: "institute_permission", restricted: true, capacity: 30 }]);
  });

  it("answers false for an unknown room", async () => {
    await asAdmin(db);
    const { rows } = await db.query<{ a: boolean; b: boolean }>(
      "select public.set_room_overrides('NOPE', 'other', null) as a, public.set_room_capacity('NOPE', 5) as b",
    );
    expect(rows).toEqual([{ a: false, b: false }]);
  });

  it("refuses a capacity override below 1 from an admin too", async () => {
    await asAdmin(db);
    await expect(db.query("select public.set_room_capacity('A-1', 0)")).rejects.toThrow("rooms_capacity_override_positive");
  });

  it.each([...notAdmins, ["the service role", (d: PGlite) => actAsService(d)] as const])(
    "does not let %s set overrides",
    async (_, become) => {
      await become(db);
      await expect(db.query("select public.set_room_overrides('A-1', 'other', false)")).rejects.toThrow("admins only");
      await expect(db.query("select public.set_room_capacity('A-1', 45)")).rejects.toThrow("admins only");
    },
  );

  it("lets a visitor without a session not even call them", async () => {
    await actAsAnon(db);
    await expect(db.query("select public.set_room_overrides('A-1', 'other', false)")).rejects.toThrow("permission denied");
    await expect(db.query("select public.set_room_capacity('A-1', 45)")).rejects.toThrow("permission denied");
  });

  it("keeps rooms read-only for an admin outside the functions", async () => {
    await asAdmin(db);
    await expect(db.exec("update public.rooms set complexity_override = 'other' where code = 'A-1'")).rejects.toThrow(
      "permission denied",
    );
  });

  it("makes the admin functions security definer with an empty search_path", async () => {
    const { rows } = await db.query<{ name: string; definer: boolean; config: string[] }>(
      `select p.proname as name, p.prosecdef as definer, p.proconfig as config from pg_proc p
       where p.proname in ('set_room_overrides', 'set_room_capacity') order by 1`,
    );
    expect(rows).toEqual([
      { name: "set_room_capacity", definer: true, config: ['search_path=""'] },
      { name: "set_room_overrides", definer: true, config: ['search_path=""'] },
    ]);
  });
});

describe("apply_room_sync with the rules and overrides", () => {
  const up = (code: string, asioId: string, extra: Record<string, unknown> = {}) => ({
    code,
    asioId,
    capacity: 30,
    restricted: false,
    ...extra,
  });
  const apply = (upserts: unknown[]) =>
    db.query("select public.apply_room_sync($1::jsonb, '2026-12-02T10:00:00Z')", [
      JSON.stringify({ release: [], deactivate: [], upserts, counts: {} }),
    ]);
  const room = async (code: string) =>
    (
      await db.query<Record<string, unknown>>(
        `select asio_restricted, restricted, complexity, complexity_override, restricted_override, capacity_override
         from public.rooms where code = $1`,
        [code],
      )
    ).rows[0];

  beforeEach(async () => {
    await actAsAdmin(db);
    await db.exec(
      `insert into public.rooms (code, asio_id, capacity, asio_class, asio_restricted, complexity_override, restricted_override, capacity_override)
       values ('A-1', '1', 30, 'ARV', true, 'other', false, 45),
              ('DEMO-1', null, 20, null, null, 'google_form', true, 10)`,
    );
    await actAsService(db);
  });

  it("never writes the overrides, and leaves rows outside the plan alone", async () => {
    const demoBefore = await room("DEMO-1");
    await apply([up("A-1", "1", { restricted: true, asioClass: "ARV", asioRestricted: false, complexity: "contact_owner" })]);
    expect(await room("A-1")).toEqual({
      asio_restricted: false,
      restricted: true,
      complexity: "other",
      complexity_override: "other",
      restricted_override: false,
      capacity_override: 45,
    });
    expect(await room("DEMO-1")).toEqual(demoBefore);
  });

  it("keeps the stored own \"*\" when the plan does not give it, and stores null for a new room", async () => {
    await apply([up("A-1", "1"), up("B-2", "2")]);
    expect((await room("A-1")).asio_restricted).toBe(true);
    expect((await room("B-2")).asio_restricted).toBeNull();
  });

  it.each([
    ["text", "yes"],
    ["null", null],
  ])("refuses an asioRestricted given as %s", async (_, value) => {
    await expect(apply([up("A-1", "1", { asioRestricted: value })])).rejects.toThrow("invalid plan item");
  });

  it("adds a rule with the defaults for a new class and keeps an existing rule", async () => {
    await actAsAdmin(db);
    await db.exec("update public.room_class_rules set restricted = false where asio_class = 'ARV'");
    await actAsService(db);
    await apply([up("A-1", "1", { asioClass: "ARV" }), up("B-2", "2", { asioClass: "LAB" }), up("C-3", "3", { asioClass: null })]);
    const current = await rules();
    expect(Object.keys(current)).toHaveLength(15);
    expect(current.LAB).toEqual({ complexity: null, restricted: false, synced: true });
    expect(current.ARV.restricted).toBe(false);
  });
});
