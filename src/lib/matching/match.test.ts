import { describe, expect, it } from "vitest";
import { match } from "./match";
import { buildProblem } from "./problem";
import { enumerationSolver, type Solver } from "./solver";
import { bruteForceBest, maxRoomsPerStart, randomInput } from "./testing/random-input";
import type { MatchInput } from "./types";

const day = { start: "2026-11-30T22:00:00Z", end: "2026-12-01T22:00:00Z" };

/** 08:00–10:00 UTC on 1 December, a one-hour event, two rooms and no curricula. */
function input(overrides: Partial<MatchInput> = {}): MatchInput {
  return {
    durationMinutes: 60,
    attendees: null,
    weights: {},
    timeWindows: [{ ...day, days: [{ ...day, ranges: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T10:00:00Z" }] }] }],
    rooms: [
      { code: "A", capacity: 20, complexity: "google_form", busy: [] },
      { code: "B", capacity: 50, complexity: "google_form", busy: [] },
    ],
    curricula: [],
    ...overrides,
  };
}

const best = async (i: MatchInput) => (await match(i, enumerationSolver)).best;

describe("match", () => {
  it("takes the first-ranked room at the earliest start", async () => {
    expect(await best(input())).toEqual({ room: 0, start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z", score: 1 });
  });

  it("moves past a booking, but not past one that ends at the start", async () => {
    const rooms = input().rooms;
    const booked = { start: "2026-12-01T07:00:00Z", end: "2026-12-01T08:15:00Z" };
    // Room fit ranks above the start, so room 0 keeps the event at its next free start.
    expect(await best(input({ rooms: [{ ...rooms[0], busy: [booked] }, rooms[1]] }))).toMatchObject({ room: 0, start: "2026-12-01T08:15:00Z" });
    const endsAtStart = { start: "2026-12-01T07:00:00Z", end: "2026-12-01T08:00:00Z" };
    expect(await best(input({ rooms: [{ ...rooms[0], busy: [endsAtStart] }, rooms[1]] }))).toMatchObject({ room: 0, start: "2026-12-01T08:00:00Z" });
  });

  it("takes another room when the first is booked over the whole range", async () => {
    const rooms = input().rooms;
    const allDay = { start: "2026-12-01T07:00:00Z", end: "2026-12-01T10:00:00Z" };
    expect((await best(input({ rooms: [{ ...rooms[0], busy: [allDay] }, rooms[1]] })))?.room).toBe(1);
  });

  it.each([
    [20, 0],
    [21, 1],
    [50, 1],
    [51, null],
  ])("with %i attendees picks room %s by capacity", async (attendees, room) => {
    expect((await best(input({ attendees })))?.room ?? null).toBe(room);
  });

  it.each([
    [0, null],
    [0.004, null],
    [0.005, 0],
    [0.01, 0],
  ])("excludes a room only when its weight rounds to 0 (weight %s → room %s)", async (weight, room) => {
    const only = { ...input().rooms[0], complexity: "institute_permission" as const };
    expect((await best(input({ weights: { institute_permission: weight }, rooms: [only] })))?.room ?? null).toBe(room);
  });

  it("prefers a lower-ranked room with a much better weight", async () => {
    const rooms = input().rooms;
    const weighted = input({ rooms: [{ ...rooms[0], complexity: "other" }, rooms[1]] });
    // fit: room 0 = 30 × 2 = 60, room 1 = 100 × 1 = 100.
    expect(await best(weighted)).toMatchObject({ room: 1, score: 0.5 });
  });

  it("avoids the first curriculum's class before the second's and reports the clash", async () => {
    const result = await match(
      input({
        curricula: [
          { classes: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T08:45:00Z" }] },
          { classes: [{ start: "2026-12-01T08:45:00Z", end: "2026-12-01T10:00:00Z", course: "IFI6001" }] },
        ],
      }),
      enumerationSolver,
    );
    // Any start clashes with the second; 08:45 and later avoid the first (weight 2).
    expect(result.best).toEqual({ room: 0, start: "2026-12-01T08:45:00Z", end: "2026-12-01T09:45:00Z", score: 0.67 });
    expect(result.clashes).toEqual([
      { curriculum: 1, course: "IFI6001", conflicts: [{ start: "2026-12-01T08:45:00Z", end: "2026-12-01T10:00:00Z" }] },
    ]);
  });

  it("counts a curriculum once when three of its parallel classes overlap the start", async () => {
    const at = (start: string, end: string) => ({ start: `2026-12-01T${start}:00Z`, end: `2026-12-01T${end}:00Z` });
    const nested = { classes: [at("08:00", "09:30"), at("08:00", "09:30"), at("08:00", "11:30")] };
    const other = { classes: [at("08:30", "09:30")] };
    const result = await match(
      input({ timeWindows: [{ ...day, days: [{ ...day, ranges: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" }] }] }], curricula: [nested, other] }),
      enumerationSolver,
    );
    // Every start clashes with both curricula: 2 + 1 = 3 of a total of 3, so the score is 0.
    expect(result.best).toMatchObject({ start: "2026-12-01T08:00:00Z", score: 0 });
    expect(result.clashes.map((c) => c.curriculum)).toEqual([0, 1]);
    expect(result.clashes[0].conflicts).toEqual([at("08:00", "11:30")]);
  });

  it("lists each clashing course of a curriculum once, with merged conflicts", async () => {
    const lesson = (start: string, end: string, course?: string) => ({ start: `2026-12-01T${start}:00Z`, end: `2026-12-01T${end}:00Z`, course });
    const result = await match(
      input({
        timeWindows: [{ ...day, days: [{ ...day, ranges: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" }] }] }],
        curricula: [{ classes: [lesson("08:00", "08:30", "C1"), lesson("08:30", "09:00", "C1"), lesson("08:15", "08:45", "C2"), lesson("09:00", "10:00", "C3")] }],
      }),
      enumerationSolver,
    );
    expect(result.clashes).toEqual([
      { curriculum: 0, course: "C1", conflicts: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" }] },
      { curriculum: 0, course: "C2", conflicts: [{ start: "2026-12-01T08:15:00Z", end: "2026-12-01T08:45:00Z" }] },
    ]);
  });

  it("answers null when nothing fits, without calling the solver", async () => {
    const never: Solver = { solve: () => Promise.reject(new Error("called")) };
    expect(await match(input({ attendees: 1000 }), never)).toEqual({ best: null, clashes: [] });
  });

  it.each([null, -1, 2.5, 99])("fails the search when the solver answers %s", async (answer) => {
    const wrong: Solver = { solve: async () => answer };
    await expect(match(input(), wrong)).rejects.toMatchObject({ code: "solver_failed" });
  });

  it("matches a brute force over every room and start on random inputs", async () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const i = randomInput(seed);
      const result = await best(i);
      expect(result && { room: result.room, start: result.start }, `seed ${seed}`).toEqual(bruteForceBest(i));
    }
  });

  it("keeps at most one room per complexity class at each start on random inputs", () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      expect(maxRoomsPerStart(buildProblem(randomInput(seed)).problem), `seed ${seed}`).toBeLessThanOrEqual(5);
    }
  });

  it("prunes pairs on random inputs", () => {
    let pruned = 0;
    for (let seed = 1; seed <= 100; seed += 1) {
      const i = randomInput(seed);
      const { problem, starts } = buildProblem(i);
      pruned += starts.length * problem.roomFit.length - problem.pairRoom.length;
    }
    expect(pruned).toBeGreaterThan(0);
  });
});

describe("match, cases found by the test audit", () => {
  it.each([-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY, 1e18])("rejects a complexity weight of %s", async (weight) => {
    await expect(match(input({ weights: { google_form: weight } }), enumerationSolver)).rejects.toMatchObject({
      code: "invalid_weight",
    });
  });

  it.each([0, 0.005, 1])("accepts a complexity weight of %s", async (weight) => {
    await expect(match(input({ weights: { google_form: weight } }), enumerationSolver)).resolves.toBeDefined();
  });
});
