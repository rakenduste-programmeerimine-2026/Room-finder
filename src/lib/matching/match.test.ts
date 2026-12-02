import { describe, expect, it } from "vitest";
import { match } from "./match";
import { buildProblem } from "./problem";
import { enumerationSolver, type Solver } from "./solver";
import { bruteForceBest, maxRoomsPerStart, randomInput } from "./testing/random-input";
import { hardestSemester, tallinn } from "./testing/tlu-model";
import { toInstant } from "./intervals";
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

  it("counts a shared lecture once for its curriculum but lists it under each chosen course", async () => {
    const at = (from: string, to: string) => ({ start: `2026-12-01T${from}:00Z`, end: `2026-12-01T${to}:00Z` });
    const other = { classes: [at("08:00", "09:00")] };
    const single = await match(input({ curricula: [{ classes: [{ ...at("07:00", "11:00"), course: "C1" }] }, other] }), enumerationSolver);
    const shared = await match(
      input({ curricula: [{ classes: [{ ...at("07:00", "11:00"), course: "C1" }, { ...at("07:00", "11:00"), course: "C2" }] }, other] }),
      enumerationSolver,
    );
    expect(shared.best).toEqual(single.best);
    expect(shared.clashes.filter((c) => c.curriculum === 0)).toEqual([
      { curriculum: 0, course: "C1", conflicts: [at("07:00", "11:00")] },
      { curriculum: 0, course: "C2", conflicts: [at("07:00", "11:00")] },
    ]);
  });

  it("lets a booking without a course block the time in a curriculum with chosen courses (#23: keep them)", async () => {
    const at = (from: string, to: string) => ({ start: `2026-12-01T${from}:00Z`, end: `2026-12-01T${to}:00Z` });
    // C1 is chosen; the consultation at 08:30–09:00 has no course code.
    const curriculum = { classes: [{ ...at("08:00", "08:30"), course: "C1" }, at("08:30", "09:00")] };
    const result = await match(input({ curricula: [curriculum] }), enumerationSolver);
    // Without the consultation 08:30 would be free; with it the first free start is 09:00.
    expect(result.best).toMatchObject({ start: "2026-12-01T09:00:00Z" });
    expect(result.clashes).toEqual([]);
    const only = (from: string, to: string) =>
      input().timeWindows.map((p) => ({ ...p, days: p.days.map((d) => ({ ...d, ranges: [at(from, to)] })) }));
    const forced = await match(input({ curricula: [curriculum], timeWindows: only("08:30", "09:30") }), enumerationSolver);
    expect(forced.clashes).toEqual([{ curriculum: 0, conflicts: [at("08:30", "09:00")] }]); // reported without a course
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

  it("does not count a curriculum without classes as a clash, but keeps its weight in the score (#22 Decisions: yes)", async () => {
    const everyStart = { classes: [{ start: "2026-12-01T07:00:00Z", end: "2026-12-01T11:00:00Z" }] };
    const alone = await match(input({ curricula: [everyStart] }), enumerationSolver);
    const withEmpty = await match(input({ curricula: [{ classes: [] }, everyStart] }), enumerationSolver);
    expect(withEmpty.best).toMatchObject({ room: alone.best!.room, start: alone.best!.start });
    expect(withEmpty.clashes.map((c) => c.curriculum)).toEqual([1]);
    expect(alone.best!.score).toBe(0); // 1 − 1/1
    expect(withEmpty.best!.score).toBe(0.67); // 1 − 1/3: the empty first curriculum still weighs 2 of 3
  });

  it("fits an event exactly into a gap between two bookings, and not into one a minute shorter", async () => {
    const rooms = input().rooms;
    const around = (end: string) => [
      { start: "2026-12-01T07:00:00Z", end: "2026-12-01T08:15:00Z" },
      { start: end, end: "2026-12-01T10:00:00Z" },
    ];
    expect(await best(input({ rooms: [{ ...rooms[0], busy: around("2026-12-01T09:15:00Z") }, rooms[1]] }))).toMatchObject({ room: 0, start: "2026-12-01T08:15:00Z" });
    expect(await best(input({ rooms: [{ ...rooms[0], busy: around("2026-12-01T09:14:00Z") }, rooms[1]] }))).toMatchObject({ room: 1, start: "2026-12-01T08:00:00Z" });
  });

  it("breaks a tie in fit by the earlier start, then by rank", async () => {
    // fit: room 0 = 50 × 2 = 100, room 1 = 100 × 1 = 100.
    const [a, b] = input().rooms;
    const tied = (busy: { start: string; end: string }[]) =>
      input({ weights: { other: 0.5 }, rooms: [{ ...a, complexity: "other", busy }, b] });
    expect(await best(tied([{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T08:15:00Z" }]))).toMatchObject({ room: 1, start: "2026-12-01T08:00:00Z" });
    expect(await best(tied([]))).toMatchObject({ room: 0, start: "2026-12-01T08:00:00Z" });
  });

  it("gives the same answer when a booking is listed twice or touches another", async () => {
    const rooms = input().rooms;
    const booking = { start: "2026-12-01T08:00:00Z", end: "2026-12-01T08:30:00Z" };
    const touching = { start: "2026-12-01T08:30:00Z", end: "2026-12-01T08:45:00Z" };
    const once = await best(input({ rooms: [{ ...rooms[0], busy: [booking, touching] }, rooms[1]] }));
    const twice = await best(input({ rooms: [{ ...rooms[0], busy: [booking, booking, touching] }, rooms[1]] }));
    expect(twice).toEqual(once);
    expect(once).toMatchObject({ room: 0, start: "2026-12-01T08:45:00Z" });
  });

  // Local Tallinn days as UTC windows; a slice keeps every day that overlaps one, whatever its
  // bounds: the tool's Tallinn days, the CSV's UTC days and its long weekend days (#65).
  const localDays = (first: string, count: number, step = 1): [string, string][] =>
    Array.from({ length: count }, (_, i) => {
      const date = new Date(Date.parse(`${first}T00:00:00Z`) + i * step * 86_400_000).toISOString().slice(0, 10);
      const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      return [toInstant(tallinn(date, 0)), toInstant(tallinn(next, 0))];
    });

  it.each([
    ["three weekdays of week 6", localDays("2026-11-09", 3)],
    ["the first four Sundays, weekend sessions included", localDays("2026-10-04", 4, 7)],
    ["the last three days, across the spring change", localDays("2027-03-25", 3)],
    // Week 2: a CSV Thursday 22–24 Z touching Friday 00–01 Z, and a weekend CSV day (#65).
    ["Thursday to Sunday of week 2, across UTC midnight", localDays("2026-10-08", 4)],
  ])("matches a brute force on the realistic TLÜ data over %s", async (_name, windows) => {
    const full = hardestSemester({ windows: "everything", attendees: 40 });
    const overlaps = (d: { start: string; end: string }) => windows.some(([from, to]) => d.start < to && d.end > from);
    const timeWindows = full.timeWindows
      .map((period) => ({ ...period, days: period.days.filter(overlaps) }))
      .filter((period) => period.days.length > 0);
    const slice = { ...full, timeWindows };
    const result = (await match(slice, enumerationSolver)).best;
    expect(result && { room: result.room, start: result.start }).toEqual(bruteForceBest(slice));
  }, 60_000);

  it.each([0, 0.005, 1])("accepts a complexity weight of %s", async (weight) => {
    await expect(match(input({ weights: { google_form: weight } }), enumerationSolver)).resolves.toBeDefined();
  });
});
