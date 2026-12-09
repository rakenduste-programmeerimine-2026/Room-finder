// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { AsioPort } from "@/lib/asio/types";
import { enumerationSolver } from "@/lib/matching/solver";
import { runSearch } from "./run";
import { toRequest, type RoomRow, type SearchRow } from "./stored";
import { createMemorySearchStore, type SearchStore } from "./store";

const day = { start: "2026-11-30T22:00:00Z", end: "2026-12-01T22:00:00Z" };
const rooms: RoomRow[] = [{ code: "DEMO-101", capacity: 20, complexity: "google_form", active: true }];
const row: SearchRow = {
  id: "s1",
  duration_minutes: 60,
  attendees: null,
  room_items: [{ room_code: "DEMO-101" }],
  complexity_weights: {},
  time_windows: [{ source: "tool", ...day, days: [{ ...day, ranges: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T10:00:00Z" }] }] }],
  curricula: null,
};
const loaded = toRequest(row, rooms);

const asio = (overrides: Partial<AsioPort> = {}): AsioPort => ({
  rooms: async () => [{ id: "9001", code: "DEMO-101", capacity: 20, restricted: false }],
  week: async () => [],
  ...overrides,
});

function claimed() {
  const store = createMemorySearchStore();
  store.add("s1");
  void store.claim("s1");
  return store;
}

describe("runSearch", () => {
  it("saves the result of a search that finds a time", async () => {
    const store = claimed();
    const now = () => Date.parse("2026-11-29T10:01:00Z");
    expect(await runSearch(loaded, { asio: asio(), solver: enumerationSolver, store, nextSemesterStart: "2027-02-01T22:00:00Z", now })).toBe("done");
    expect(store.get("s1")).toMatchObject({
      status: "done",
      result: {
        best: { room_code: "DEMO-101", start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" },
        unsuitable_groups: [],
        warnings: [],
        checked_at: "2026-11-29T10:01:00Z", // #96
      },
    });
  });

  it("saves the Estonian message and logs the details when the search fails", async () => {
    const store = claimed();
    const log = vi.fn();
    const failing = asio({ rooms: async () => [] }); // ASIO does not list DEMO-101
    expect(await runSearch(loaded, { asio: failing, solver: enumerationSolver, store, nextSemesterStart: "2027-02-01T22:00:00Z", log })).toBe("failed");
    expect(store.get("s1")).toEqual({ status: "failed", error: "Neid ruume ASIOs ei ole: DEMO-101. Eemalda need ruumide grupist." });
    expect(log).toHaveBeenCalledWith("Search s1 failed", expect.objectContaining({ code: "rooms_not_in_asio" }));
  });

  it("never throws, even when the failure cannot be saved", async () => {
    const broken: SearchStore = {
      claim: async () => true,
      finish: async () => {
        throw new Error("database down");
      },
      fail: async () => {
        throw new Error("database down");
      },
    };
    const log = vi.fn();
    await expect(runSearch(loaded, { asio: asio(), solver: enumerationSolver, store: broken, nextSemesterStart: "2027-02-01T22:00:00Z", log })).resolves.toBe("failed");
    expect(log).toHaveBeenCalledWith("Search s1: could not save the failure", expect.any(Error));
  });
});
