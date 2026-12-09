// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createSearchSource } from "@/lib/asio/source";
import { asioWeeksCovering } from "@/lib/asio/tallinn";
import type { AsioBooking, AsioPort, AsioResource } from "@/lib/asio/types";
import { toInstant, toMs } from "@/lib/matching/intervals";
import { match } from "@/lib/matching/match";
import { enumerationSolver, type Solver } from "@/lib/matching/solver";
import { random } from "@/lib/matching/testing/random-input";
import type { Interval, MatchInput, TimeWindows } from "@/lib/matching/types";
import { SearchError, estimateFetches, search, type SearchRequest } from "./search";

/** A fake ASIO: bookings per resource; `fresh` reads may see other data. Counts every load. */
function fakeAsio(data: {
  rooms: Record<string, Interval[]>; // by room code; the ASIO id is "id-<code>"
  groups?: Record<string, (Interval & { courses?: string[] })[]>;
  freshRooms?: Record<string, Interval[]>;
}) {
  const loads: string[] = [];
  let next = 0;
  const bookings = (list: (Interval & { courses?: string[] })[], monday: string): AsioBooking[] =>
    list
      .filter((b) => asioWeeksCovering(b.start, b.end)[0] === monday)
      .map((b) => ({ id: `b${next++}`, start: b.start, end: b.end, courses: b.courses ?? [] }));
  const port: AsioPort = {
    rooms: async () => Object.keys(data.rooms).map((code) => ({ id: `id-${code}`, code, capacity: 50, restricted: false })),
    week: async (resource: AsioResource, monday: string, options?: { fresh?: boolean }) => {
      loads.push(`${resource.kind}:${resource.id}:${monday}${options?.fresh ? ":fresh" : ""}`);
      if (resource.kind === "group") return bookings(data.groups?.[resource.id] ?? [], monday);
      const code = resource.id.replace(/^id-/, "");
      const list = options?.fresh && data.freshRooms?.[code] ? data.freshRooms[code] : data.rooms[code];
      return bookings(list ?? [], monday);
    },
  };
  return { port, loads };
}

// The enumeration oracle stands in for CP-SAT, which the contract tests of #22 compare it with.
const ports = (asio: AsioPort, solver: Solver = enumerationSolver) => ({ asio, solver });
const at = (date: string, from: string, to: string): Interval => ({ start: `${date}T${from}:00Z`, end: `${date}T${to}:00Z` });

/** One Tallinn winter day per date (22:00Z to 22:00Z) with one range each. */
function windows(...days: [date: string, from: string, to: string][]): TimeWindows {
  const list = days.map(([date, from, to]) => {
    const start = toInstant(toMs(`${date}T00:00:00Z`) - 2 * 3_600_000);
    return { start, end: toInstant(toMs(start) + 86_400_000), ranges: [at(date, from, to)] };
  });
  return [{ source: "tool", start: list[0].start, end: list.at(-1)!.end, days: list }];
}

function request(overrides: Partial<SearchRequest> = {}): SearchRequest {
  return {
    durationMinutes: 60,
    attendees: null,
    weights: {},
    timeWindows: windows(["2026-12-01", "08:00", "10:00"]),
    rooms: [
      { code: "DEMO-A", capacity: 20, complexity: "google_form" },
      { code: "DEMO-B", capacity: 20, complexity: "google_form" },
    ],
    curricula: [],
    ...overrides,
  };
}

describe("search", () => {
  it("takes the first room at the first start, reading only its week, then once more fresh", async () => {
    const asio = fakeAsio({ rooms: { "DEMO-A": [], "DEMO-B": [] } });
    const outcome = await search(request(), ports(asio.port));
    expect(outcome.result.best).toMatchObject({ room: 0, start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" });
    // Room B cannot win while A is free, so no pair needs its page and the slot stays empty.
    expect(asio.loads).toEqual(["room:id-DEMO-A:2026-11-30", "room:id-DEMO-A:2026-11-30:fresh"]);
  });

  it("moves past a booking in the first room before trying the second, as the matching ranks fit above start", async () => {
    const asio = fakeAsio({ rooms: { "DEMO-A": [at("2026-12-01", "07:00", "08:15")], "DEMO-B": [] } });
    expect((await search(request(), ports(asio.port))).result.best).toMatchObject({ room: 0, start: "2026-12-01T08:15:00Z" });
  });

  it("reads the winner's own room when a better-ranked room is too small (found by the random comparison)", async () => {
    // Room A has 10 seats for 20 attendees, so the solver never sees it; its pages must not stand in for B's.
    const asio = fakeAsio({ rooms: { "DEMO-A": [], "DEMO-B": [at("2026-12-01", "08:00", "09:00")] } });
    const rooms = [
      { code: "DEMO-A", capacity: 10, complexity: "google_form" as const },
      { code: "DEMO-B", capacity: 30, complexity: "google_form" as const },
    ];
    const outcome = await search(request({ attendees: 20, rooms }), ports(asio.port));
    expect(outcome.result.best).toMatchObject({ room: 1, start: "2026-12-01T09:00:00Z" });
    expect(asio.loads).not.toContain("room:id-DEMO-A:2026-11-30");
  });

  it("fails, naming them, when ASIO does not list some of the rooms (#23: Fail the search)", async () => {
    const asio = fakeAsio({ rooms: { "DEMO-B": [] } });
    await expect(search(request(), ports(asio.port))).rejects.toMatchObject({ code: "rooms_not_in_asio", details: ["DEMO-A"] });
    expect(asio.loads).toEqual([]);
  });

  it("avoids a curriculum's class and reports it when it cannot", async () => {
    const asio = fakeAsio({
      rooms: { "DEMO-A": [], "DEMO-B": [] },
      groups: { "DEMO-1": [{ ...at("2026-12-01", "08:00", "09:00"), courses: ["DEM6001.DT"] }] },
    });
    const avoided = await search(request({ curricula: [{ groups: ["DEMO-1"], courses: null }] }), ports(asio.port));
    expect(avoided.result.best).toMatchObject({ room: 0, start: "2026-12-01T09:00:00Z" });
    expect(avoided.result.clashes).toEqual([]);

    const forced = await search(
      request({ timeWindows: windows(["2026-12-01", "08:00", "09:00"]), curricula: [{ groups: ["DEMO-1"], courses: ["DEM6001.DT"] }] }),
      ports(fakeAsio({ rooms: { "DEMO-A": [], "DEMO-B": [] }, groups: { "DEMO-1": [{ ...at("2026-12-01", "08:00", "09:00"), courses: ["DEM6001.DT"] }] } }).port),
    );
    expect(forced.result.clashes).toEqual([{ curriculum: 0, course: "DEM6001.DT", conflicts: [at("2026-12-01", "08:00", "09:00")] }]);
  });

  it("reads later weeks only while they could still win", async () => {
    // Three weeks; the first is free, so weeks 2 and 3 are never read.
    const asio = fakeAsio({ rooms: { "DEMO-A": [], "DEMO-B": [] }, groups: { "DEMO-1": [] } });
    const outcome = await search(
      request({
        timeWindows: windows(["2026-12-01", "08:00", "10:00"], ["2026-12-08", "08:00", "10:00"], ["2026-12-15", "08:00", "10:00"]),
        curricula: [{ groups: ["DEMO-1"], courses: null }],
      }),
      ports(asio.port),
    );
    expect(outcome.result.best).toMatchObject({ start: "2026-12-01T08:00:00Z" });
    expect(asio.loads.every((load) => load.includes("2026-11-30"))).toBe(true);
  });

  it("reads the next week when every start of the first clashes", async () => {
    const asio = fakeAsio({
      rooms: { "DEMO-A": [], "DEMO-B": [] },
      groups: { "DEMO-1": [at("2026-12-01", "07:00", "11:00")] },
    });
    const outcome = await search(
      request({
        timeWindows: windows(["2026-12-01", "08:00", "10:00"], ["2026-12-08", "08:00", "10:00"]),
        curricula: [{ groups: ["DEMO-1"], courses: null }],
      }),
      ports(asio.port),
    );
    expect(outcome.result.best).toMatchObject({ room: 0, start: "2026-12-08T08:00:00Z" });
    expect(outcome.result.clashes).toEqual([]);
  });

  it("uses the Tallinn weeks on both sides of the autumn change", async () => {
    // Sunday 25.10 belongs to the week of Monday 19.10; Monday 26.10 starts the next.
    const day = (date: string, utcStart: string) => ({ start: utcStart, end: toInstant(toMs(utcStart) + 86_400_000) });
    const sunday = day("2026-10-25", "2026-10-24T21:00:00Z");
    const monday = day("2026-10-26", "2026-10-25T22:00:00Z");
    const timeWindows: TimeWindows = [
      {
        source: "tool",
        start: sunday.start,
        end: monday.end,
        days: [
          { ...sunday, end: "2026-10-25T22:00:00Z", ranges: [{ start: "2026-10-25T20:00:00Z", end: "2026-10-25T22:00:00Z" }] },
          { ...monday, ranges: [{ start: "2026-10-25T22:00:00Z", end: "2026-10-26T00:00:00Z" }] },
        ],
      },
    ];
    const asio = fakeAsio({ rooms: { "DEMO-A": [{ start: "2026-10-25T20:00:00Z", end: "2026-10-25T22:00:00Z" }] } });
    const outcome = await search(request({ timeWindows, rooms: [{ code: "DEMO-A", capacity: 20, complexity: "google_form" }] }), ports(asio.port));
    expect(outcome.result.best).toMatchObject({ start: "2026-10-25T22:00:00Z" });
    expect(asio.loads).toContain("room:id-DEMO-A:2026-10-19");
    expect(asio.loads).toContain("room:id-DEMO-A:2026-10-26");
  });

  it("fills the second ASIO slot with the next pair's page when the winner needs only one", async () => {
    // Room A is booked all day every week; B is free. Room A ranks above B, so the search tries A week by week.
    const dates = ["2026-12-01", "2026-12-08", "2026-12-15"];
    const asio = fakeAsio({ rooms: { "DEMO-A": dates.map((d) => at(d, "06:00", "18:00")), "DEMO-B": [] } });
    const outcome = await search(request({ timeWindows: windows(...dates.map((d) => [d, "08:00", "10:00"] as [string, string, string])) }), ports(asio.port));
    expect(outcome.result.best).toMatchObject({ room: 1, start: "2026-12-01T08:00:00Z" });
    // Round 2 reads A's second week and, in the free slot, B's first week.
    expect(asio.loads.slice(0, 3)).toEqual(["room:id-DEMO-A:2026-11-30", "room:id-DEMO-A:2026-12-07", "room:id-DEMO-B:2026-11-30"]);
  });

  it("asks the solver once per round, and not again to score the winner", async () => {
    const dates = ["2026-12-01", "2026-12-08", "2026-12-15"];
    const asio = fakeAsio({ rooms: { "DEMO-A": dates.map((d) => at(d, "06:00", "18:00")), "DEMO-B": [] } });
    let calls = 0;
    const counting: Solver = { solve: (problem) => (calls++, enumerationSolver.solve(problem)) };
    const outcome = await search(request({ timeWindows: windows(...dates.map((d) => [d, "08:00", "10:00"] as [string, string, string])) }), ports(asio.port, counting));
    expect(calls).toBe(outcome.rounds);
  });

  it.each([-1, 2.5, 99, null])("fails when the solver answers %s, which is not a pair", async (answer) => {
    const asio = fakeAsio({ rooms: { "DEMO-A": [], "DEMO-B": [] } });
    const wrong: Solver = { solve: async () => answer };
    await expect(search(request(), ports(asio.port, wrong))).rejects.toMatchObject({ code: "solver_failed" });
  });

  it("starts over when the fresh check finds the winner booked", async () => {
    const asio = fakeAsio({
      rooms: { "DEMO-A": [], "DEMO-B": [] },
      freshRooms: { "DEMO-A": [at("2026-12-01", "08:00", "10:00")] },
    });
    const outcome = await search(request(), ports(asio.port));
    expect(outcome.recalculations).toBe(1);
    expect(outcome.result.best).toMatchObject({ room: 1, start: "2026-12-01T08:00:00Z" });
  });

  it("says when it began to read the winner's pages fresh (#96)", async () => {
    const asio = fakeAsio({ rooms: { "DEMO-A": [], "DEMO-B": [] } });
    const now = vi.fn(() => Date.parse("2026-12-01T06:00:05Z"));
    const outcome = await search(request(), { ...ports(asio.port), now });
    expect(outcome.checkedAt).toBe("2026-12-01T06:00:05Z");
    expect(now).toHaveBeenCalledTimes(1); // only the final check reads the clock
  });

  it("keeps the earlier time of a page checked before a recalculation (#96)", async () => {
    // The group's week is read fresh in the first check, at 06:00:05; ASIO never reads it fresh
    // again in this search (#23), so the answer after the recalculation is only that fresh.
    const asio = fakeAsio({
      rooms: { "DEMO-A": [], "DEMO-B": [] },
      groups: { "DEMO-1": [] },
      freshRooms: { "DEMO-A": [at("2026-12-01", "08:00", "10:00")] },
    });
    const times = [Date.parse("2026-12-01T06:00:05Z"), Date.parse("2026-12-01T06:00:20Z")];
    const outcome = await search(request({ curricula: [{ groups: ["DEMO-1"], courses: null }] }), { ...ports(asio.port), now: () => times.shift()! });
    expect(outcome.recalculations).toBe(1);
    expect(outcome.result.best).toMatchObject({ room: 1 });
    expect(outcome.checkedAt).toBe("2026-12-01T06:00:05Z");
  });

  it("takes the later time when no page was checked before (#96)", async () => {
    const asio = fakeAsio({
      rooms: { "DEMO-A": [], "DEMO-B": [] },
      freshRooms: { "DEMO-A": [at("2026-12-01", "08:00", "10:00")] },
    });
    const times = [Date.parse("2026-12-01T06:00:05Z"), Date.parse("2026-12-01T06:00:20Z")];
    const outcome = await search(request(), { ...ports(asio.port), now: () => times.shift()! });
    expect(outcome.recalculations).toBe(1);
    expect(outcome.checkedAt).toBe("2026-12-01T06:00:20Z");
  });

  it("checks nothing and has no check time when nothing fits (#96)", async () => {
    const asio = fakeAsio({ rooms: { "DEMO-A": [at("2026-12-01", "06:00", "18:00")], "DEMO-B": [at("2026-12-01", "06:00", "18:00")] } });
    const now = vi.fn(() => Date.parse("2026-12-01T06:00:05Z"));
    const outcome = await search(request(), { ...ports(asio.port), now });
    expect(outcome.result.best).toBeNull();
    expect(outcome.checkedAt).toBeNull();
    expect(now).not.toHaveBeenCalled();
    expect(asio.loads.some((load) => load.endsWith(":fresh"))).toBe(false);
  });

  it("fails clearly after two recalculations", async () => {
    const booked = [at("2026-12-01", "08:00", "10:00")];
    const rooms = ["A", "B", "C", "D"].map((c) => ({ code: `DEMO-${c}`, capacity: 20, complexity: "google_form" as const }));
    const asio = fakeAsio({
      rooms: Object.fromEntries(rooms.map((r) => [r.code, []])),
      freshRooms: Object.fromEntries(rooms.map((r) => [r.code, booked])),
    });
    await expect(search(request({ rooms }), ports(asio.port))).rejects.toMatchObject({ code: "unstable" });
  });

  it("refuses at once when even the fewest pages exceed the budget", async () => {
    const asio = fakeAsio({ rooms: { "DEMO-A": [], "DEMO-B": [] } });
    const curricula = Array.from({ length: 75 }, (_, i) => ({ groups: [`DEMO-${i}`], courses: null }));
    // (75 groups + 1 room) × 2 = 152 > 150.
    await expect(search(request({ curricula }), ports(asio.port))).rejects.toBeInstanceOf(SearchError);
    expect(asio.loads).toEqual([]);
    const fits = Array.from({ length: 74 }, (_, i) => ({ groups: [`DEMO-${i}`], courses: null }));
    await expect(search(request({ curricula: fits }), ports(asio.port))).resolves.toBeDefined();
  });

  it("passes on the source's budget error instead of answering from partial data", async () => {
    const fake = fakeAsio({ rooms: { "DEMO-A": [], "DEMO-B": [] } });
    const source = createSearchSource(
      { week: (resource, monday, fresh) => fake.port.week(resource, monday, { fresh }), rooms: fake.port.rooms },
      { budget: 1 }, // the room week, but not its fresh check
    );
    await expect(search(request(), ports(source))).rejects.toMatchObject({ kind: "budget" });
  });

  it("finds the same answer as the matching on all the data, on random searches over three weeks", async () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = random(seed);
      const dates = ["2026-12-01", "2026-12-09", "2026-12-17"].slice(0, r.int(1, 3));
      const someIntervals = (count: number) =>
        Array.from({ length: count }, () => {
          const date = r.pick(dates);
          const from = r.int(28, 64) * 15;
          return { start: toInstant(toMs(`${date}T00:00:00Z`) + from * 60_000), end: toInstant(toMs(`${date}T00:00:00Z`) + (from + r.int(2, 12) * 15) * 60_000) };
        });
      const rooms = Array.from({ length: r.int(1, 5) }, (_, i) => ({
        code: `DEMO-${i}`,
        capacity: r.int(5, 60),
        complexity: r.pick(["google_form", "institute_permission", "university_permission", "contact_owner", "other"] as const),
      }));
      const busy = rooms.map(() => someIntervals(r.int(0, 6)));
      const classes = Array.from({ length: r.int(0, 3) }, () => someIntervals(r.int(0, 8)));
      const req = request({
        durationMinutes: r.pick([30, 60, 90]),
        attendees: r.next() < 0.5 ? null : r.int(5, 60),
        timeWindows: windows(...dates.map((d) => [d, "07:00", "17:00"] as [string, string, string])),
        rooms,
        curricula: classes.map((_, k) => ({ groups: [`DEMO-G${k}`], courses: null })),
      });
      const full: MatchInput = {
        ...req,
        rooms: rooms.map((room, i) => ({ ...room, busy: busy[i] })),
        curricula: classes.map((list) => ({ classes: list })),
      };
      const expected = (await match(full, enumerationSolver)).best;
      const asio = fakeAsio({
        rooms: Object.fromEntries(rooms.map((room, i) => [room.code, busy[i]])),
        groups: Object.fromEntries(classes.map((list, k) => [`DEMO-G${k}`, list])),
      });
      const got = (await search(req, ports(asio.port))).result.best;
      expect(got && { room: got.room, start: got.start }, `seed ${seed}`).toEqual(expected && { room: expected.room, start: expected.start });
    }
  });
});

describe("estimateFetches", () => {
  it.each([
    [{ groups: 0, rooms: 1, weeks: 1 }, { min: 2, max: 2 }],
    [{ groups: 2, rooms: 10, weeks: 4 }, { min: 6, max: 51 }],
    [{ groups: 5, rooms: 200, weeks: 26 }, { min: 12, max: 150 }],
    [{ groups: 3, rooms: 0, weeks: 4 }, { min: 0, max: 0 }],
    [{ groups: 3, rooms: 5, weeks: 0 }, { min: 0, max: 0 }],
  ])("%o → %o", (counts, expected) => {
    expect(estimateFetches(counts)).toEqual(expected);
  });
});
