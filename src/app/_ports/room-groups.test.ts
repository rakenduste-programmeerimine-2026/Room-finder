// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createRoomGroupsAdapter } from "./room-groups";

type Result = { data: unknown; error: { code?: string; message: string } | null };

/** Just enough of a Supabase client: a session or none, and scripted query results. */
function fakeClient(options: { session?: boolean; results?: Result[] } = {}) {
  const calls: { op: string; values?: unknown; filters: [string, unknown][] }[] = [];
  const results = [...(options.results ?? [])];
  const signIn = vi.fn(async () => ({ data: { user: { id: "u1" } }, error: null }));
  const query = (op: string, values?: unknown) => {
    const call = { op, values, filters: [] as [string, unknown][] };
    calls.push(call);
    const next = async () => results.shift() ?? { data: [], error: null };
    const chain = {
      eq: (column: string, value: unknown) => (call.filters.push([column, value]), chain),
      select: () => chain,
      single: next,
      then: (resolve: (r: Result) => void, reject: (e: unknown) => void) => next().then(resolve, reject),
    };
    return chain;
  };
  const client = {
    auth: {
      getClaims: async () => ({ data: options.session === false ? null : { claims: { sub: "u1" } } }),
      signInAnonymously: signIn,
    },
    from: () => ({
      select: () => query("select"),
      insert: (values: unknown) => query("insert", values),
      update: (values: unknown) => query("update", values),
    }),
  };
  return { groups: createRoomGroupsAdapter(() => client as never), calls, signIn };
}

const row = { id: "g1", name: "Aulad", items: [{ room_code: "DEMO-301" }, { room_code: "DEMO-101" }] };
const nameError = { code: "23505", message: 'duplicate key value violates unique constraint "saved_groups_name_unique"' };

describe("RoomGroups adapter: list", () => {
  it("returns no groups and creates no user when there is no session", async () => {
    const { groups, calls, signIn } = fakeClient({ session: false });
    expect(await groups.list()).toEqual([]);
    expect(calls).toEqual([]);
    expect(signIn).not.toHaveBeenCalled();
  });

  it("reads the user's room groups with their rooms in rank order", async () => {
    const { groups, calls } = fakeClient({ results: [{ data: [row], error: null }] });
    expect(await groups.list()).toEqual([{ id: "g1", name: "Aulad", roomCodes: ["DEMO-301", "DEMO-101"] }]);
    expect(calls[0].filters).toEqual([["kind", "room"]]);
  });
});

describe("RoomGroups adapter: create", () => {
  it("saves a room group in the data model's form and returns it", async () => {
    const { groups, calls } = fakeClient({ results: [{ data: row, error: null }] });
    expect(await groups.create("Aulad", ["DEMO-301", "DEMO-101"])).toEqual({
      ok: true,
      group: { id: "g1", name: "Aulad", roomCodes: ["DEMO-301", "DEMO-101"] },
    });
    expect(calls[0].values).toEqual({ kind: "room", name: "Aulad", items: [{ room_code: "DEMO-301" }, { room_code: "DEMO-101" }] });
  });

  it("signs in anonymously before the first save", async () => {
    const { groups, signIn } = fakeClient({ session: false, results: [{ data: row, error: null }] });
    await groups.create("Aulad", ["DEMO-301"]);
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it("answers name_taken for a name the user already has", async () => {
    const { groups } = fakeClient({ results: [{ data: null, error: nameError }] });
    expect(await groups.create("Aulad", ["DEMO-301"])).toEqual({ ok: false, reason: "name_taken" });
  });

  it.each([
    { code: "23514", message: 'violates check constraint "saved_groups_name_format"' },
    { code: "23505", message: 'violates unique constraint "saved_groups_pkey"' },
  ])("rejects on any other database error (%o)", async (error) => {
    const { groups } = fakeClient({ results: [{ data: null, error }] });
    await expect(groups.create("Aulad", ["DEMO-301"])).rejects.toThrow("Ruumigrupi salvestamine ebaõnnestus");
  });
});

describe("RoomGroups adapter: update", () => {
  it("renames and reorders one room group by id, keeping the id", async () => {
    const changed = { id: "g1", name: "Suured", items: [{ room_code: "DEMO-101" }, { room_code: "DEMO-301" }] };
    const { groups, calls } = fakeClient({ results: [{ data: [changed], error: null }] });
    expect(await groups.update("g1", "Suured", ["DEMO-101", "DEMO-301"])).toEqual({
      ok: true,
      group: { id: "g1", name: "Suured", roomCodes: ["DEMO-101", "DEMO-301"] },
    });
    expect(calls[0].values).toEqual({ name: "Suured", items: [{ room_code: "DEMO-101" }, { room_code: "DEMO-301" }] });
    expect(calls[0].filters).toEqual([
      ["id", "g1"],
      ["kind", "room"],
    ]);
  });

  it("answers name_taken for another group's name", async () => {
    const { groups } = fakeClient({ results: [{ data: null, error: nameError }] });
    expect(await groups.update("g1", "Klassid", ["DEMO-101"])).toEqual({ ok: false, reason: "name_taken" });
  });

  it("rejects an update of a group that is not the user's or does not exist", async () => {
    const { groups } = fakeClient({ results: [{ data: [], error: null }] });
    await expect(groups.update("g9", "Aulad", ["DEMO-101"])).rejects.toThrow("Unknown group g9");
  });
});
