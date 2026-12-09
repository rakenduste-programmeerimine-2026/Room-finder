// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SearchError } from "./search";
import { startRun, type StartDeps } from "./start";
import type { RoomRow, SearchRow } from "./stored";
import { createMemorySearchStore } from "./store";

const ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const day = { start: "2026-11-30T22:00:00Z", end: "2026-12-01T22:00:00Z" };
const row: SearchRow = {
  id: ID,
  duration_minutes: 60,
  attendees: null,
  room_items: [{ room_code: "DEMO-101" }],
  complexity_weights: {},
  time_windows: [{ source: "tool", ...day, days: [{ ...day, ranges: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T10:00:00Z" }] }] }],
  curricula: null,
};
const rooms: RoomRow[] = [{ code: "DEMO-101", capacity: 20, complexity: "google_form", active: true }];

function deps(overrides: Partial<StartDeps> = {}) {
  const store = createMemorySearchStore();
  store.add(ID);
  return {
    store,
    deps: { userId: async () => "user-1", loadPending: async () => ({ row, rooms }), store: () => store, ...overrides } as StartDeps,
  };
}

describe("startRun", () => {
  it("claims the caller's pending search, answers 202 and hands over the run", async () => {
    const { store, deps: d } = deps();
    const answer = await startRun(ID, d);
    expect(answer).toMatchObject({ status: 202, body: { id: ID } });
    expect(answer.status === 202 && answer.run?.loaded.request.rooms).toEqual(rooms.map(({ code, capacity, complexity }) => ({ code, capacity, complexity })));
    expect(store.get(ID)?.status).toBe("running");
  });

  it.each([
    ["not a uuid", "s1", {}, 400],
    ["no session", ID, { userId: async () => null }, 401],
    ["not the caller's search, or none", ID, { loadPending: async (): Promise<null> => null }, 404],
    ["already run", ID, { loadPending: async (): Promise<"not_pending"> => "not_pending" }, 409],
    [
      "no server key yet (#57)",
      ID,
      {
        store: () => {
          throw new SearchError("not_configured", "x");
        },
      },
      503,
    ],
  ] as const)("answers %s with %i, in Estonian, without claiming", async (_name, id, overrides, status) => {
    const { store, deps: d } = deps(overrides as Partial<StartDeps>);
    const answer = await startRun(id, d);
    expect(answer.status).toBe(status);
    expect("error" in answer.body && answer.body.error).toMatch(/[äõöüÕÄÖÜa-z]/);
    expect(store.get(ID)?.status).toBe("pending");
  });

  it("refuses a second run of the same search with 409", async () => {
    const { deps: d } = deps();
    expect((await startRun(ID, d)).status).toBe(202);
    expect((await startRun(ID, d)).status).toBe(409);
  });

  it("fails the search at once, with its message, when the stored input cannot be searched", async () => {
    const { store, deps: d } = deps({ loadPending: async () => ({ row, rooms: [] }) }); // DEMO-101 not in `rooms`
    const answer = await startRun(ID, d);
    expect(answer).toEqual({ status: 202, body: { id: ID } });
    expect(store.get(ID)).toEqual({ status: "failed", error: "Neid ruume ruumide nimekirjas ei ole: DEMO-101. Eemalda need ruumide grupist." });
  });

  it("still answers 202 when the failure of bad input cannot be saved", async () => {
    const { store, deps: d } = deps({ loadPending: async () => ({ row, rooms: [] }) });
    store.fail = async () => {
      throw new Error("database down");
    };
    await expect(startRun(ID, d)).resolves.toEqual({ status: 202, body: { id: ID } });
  });
});
