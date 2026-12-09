// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createSupabaseAdminStore } from "./supabase-store";

type Answer = { data: unknown; error: { message: string } | null };

/**
 * A Supabase client that records calls. `tables` answers a query on a table or view; `rpc`
 * answers a function. The real database is checked by `tests/db/` (#69, #72, #82, #87).
 */
function fakeClient(answers: { tables?: Record<string, Answer>; rpc?: Record<string, Answer> }) {
  const rpc = vi.fn(async (name: string) => answers.rpc?.[name] ?? { data: null, error: null });
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = (table: string) => {
    const query = {
      then: (resolve: (a: Answer) => unknown) => resolve(answers.tables?.[table] ?? { data: [], error: null }),
    } as Record<string, unknown>;
    for (const method of ["select", "update", "eq", "order"]) {
      query[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return query;
      };
    }
    return query;
  };
  return { client: { rpc, from } as never, rpc, calls };
}

const ok = (data: unknown): Answer => ({ data, error: null });
const boom: Answer = { data: null, error: { message: "boom" } };

describe("Supabase admin store", () => {
  it.each([
    [true, true],
    [false, false],
    [null, false],
  ])("asks is_admin() of the caller's session (%s → %s)", async (answer, admin) => {
    const { client, rpc } = fakeClient({ rpc: { is_admin: ok(answer) } });
    expect(await createSupabaseAdminStore(client).isAdmin("anyone")).toBe(admin);
    expect(rpc).toHaveBeenCalledWith("is_admin");
  });

  it("sets and clears a room's capacity with set_room_capacity", async () => {
    const { client, rpc } = fakeClient({ rpc: { set_room_capacity: ok(true) } });
    const store = createSupabaseAdminStore(client);
    expect(await store.setRoomCapacity("A-406", 24)).toBe(true);
    expect(await store.setRoomCapacity("A-406", null)).toBe(true);
    expect(rpc).toHaveBeenCalledWith("set_room_capacity", { p_code: "A-406", p_capacity: 24 });
    expect(rpc).toHaveBeenCalledWith("set_room_capacity", { p_code: "A-406", p_capacity: null });
  });

  it("reads the queue as event types and user counts", async () => {
    const { client } = fakeClient({ rpc: { event_type_review_queue: ok([{ event_type: "Töötuba", user_count: 3 }]) } });
    expect(await createSupabaseAdminStore(client).eventTypeQueue()).toEqual([{ eventType: "Töötuba", users: 3 }]);
  });

  it("decides with decide_event_type and passes on its answer", async () => {
    const { client, rpc } = fakeClient({ rpc: { decide_event_type: ok(false) } });
    expect(await createSupabaseAdminStore(client).decideEventType("Töötuba", "rejected")).toBe(false);
    expect(rpc).toHaveBeenCalledWith("decide_event_type", { p_event_type: "Töötuba", p_decision: "rejected" });
  });

  it("reads the class rules by class", async () => {
    const { client } = fakeClient({
      tables: { room_class_rules: ok([{ asio_class: "ARV", complexity: "institute_permission", restricted: true, synced: true }]) },
    });
    expect(await createSupabaseAdminStore(client).classRules()).toEqual({ ARV: { complexity: "institute_permission", restricted: true, synced: true } });
  });

  it.each([
    [[{ asio_class: "ARV" }], true],
    [[], false], // no such class: RLS let the update through but no row matched
  ])("saves a class rule as an update of that row only (%j → %s)", async (rows, saved) => {
    const { client, calls } = fakeClient({ tables: { room_class_rules: ok(rows) } });
    const rule = { complexity: null, restricted: false, synced: true };
    expect(await createSupabaseAdminStore(client).saveClassRule("ARV", rule)).toBe(saved);
    expect(calls).toContainEqual({ table: "room_class_rules", method: "update", args: [rule] });
    expect(calls).toContainEqual({ table: "room_class_rules", method: "eq", args: ["asio_class", "ARV"] });
  });

  it("sets and clears overrides with set_room_overrides", async () => {
    const { client, rpc } = fakeClient({ rpc: { set_room_overrides: ok(true) } });
    expect(await createSupabaseAdminStore(client).setRoomOverrides("A-406", { complexity: null, restricted: false })).toBe(true);
    expect(rpc).toHaveBeenCalledWith("set_room_overrides", { p_code: "A-406", p_complexity: null, p_restricted: false });
  });

  it("lists rooms from rooms_effective, by code", async () => {
    const { client, calls } = fakeClient({
      tables: {
        rooms_effective: ok([
          {
            code: "A-406",
            asio_class: "ARV",
            capacity: 18,
            capacity_override: 18,
            complexity: "institute_permission",
            complexity_override: null,
            restricted: true,
            own_restricted: false,
            restricted_override: null,
            active: true,
          },
        ]),
      },
    });
    expect(await createSupabaseAdminStore(client).rooms()).toEqual([
      {
        code: "A-406",
        asioClass: "ARV",
        capacity: 18,
        capacityOverride: 18,
        complexity: "institute_permission",
        complexityOverride: null,
        restricted: true,
        ownRestricted: false,
        restrictedOverride: null,
        active: true,
      },
    ]);
    expect(calls).toContainEqual({ table: "rooms_effective", method: "order", args: ["code"] });
  });

  it("reads the warning date as a UTC instant, and null when not set", async () => {
    const set = fakeClient({ rpc: { get_semester_safe_until: ok("2027-01-04T22:00:00+00:00") } });
    expect(await createSupabaseAdminStore(set.client).semesterSafeUntil()).toBe("2027-01-04T22:00:00Z");
    const unset = fakeClient({ rpc: { get_semester_safe_until: ok(null) } });
    expect(await createSupabaseAdminStore(unset.client).semesterSafeUntil()).toBeNull();
  });

  it("writes the warning date with set_semester_safe_until", async () => {
    const { client, rpc } = fakeClient({});
    await createSupabaseAdminStore(client).setSemesterSafeUntil(null);
    expect(rpc).toHaveBeenCalledWith("set_semester_safe_until", { p_safe_until: null });
  });

  it.each([
    ["isAdmin", { rpc: { is_admin: boom } }],
    ["eventTypeQueue", { rpc: { event_type_review_queue: boom } }],
    ["classRules", { tables: { room_class_rules: boom } }],
    ["rooms", { tables: { rooms_effective: boom } }],
    ["semesterSafeUntil", { rpc: { get_semester_safe_until: boom } }],
    ["setSemesterSafeUntil", { rpc: { set_semester_safe_until: boom } }],
  ] as const)("rejects when %s fails, so the action logs it", async (method, answers) => {
    const store = createSupabaseAdminStore(fakeClient(answers).client);
    const call = {
      isAdmin: () => store.isAdmin("admin-1"),
      eventTypeQueue: () => store.eventTypeQueue(),
      classRules: () => store.classRules(),
      rooms: () => store.rooms(),
      semesterSafeUntil: () => store.semesterSafeUntil(),
      setSemesterSafeUntil: () => store.setSemesterSafeUntil(null),
    }[method];
    await expect(call()).rejects.toThrow(/boom/);
  });
});
