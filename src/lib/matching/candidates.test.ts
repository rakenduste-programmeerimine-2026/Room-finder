import { describe, expect, it } from "vitest";
import { MAX_STARTS, MAX_WEEKS, candidateStarts, weekOf } from "./candidates";
import { toInstant, toMs } from "./intervals";
import type { TimeWindows } from "./types";

type Range = { start: string; end: string; slots?: { start: string; end: string }[] };

/** One period and one day (a Tallinn winter day, 22:00Z to 22:00Z) holding the ranges. */
function windows(ranges: Range[], day = { start: "2026-11-30T22:00:00Z", end: "2026-12-01T22:00:00Z" }): TimeWindows {
  return [{ ...day, days: [{ ...day, ranges }] }];
}

const starts = (w: TimeWindows, minutes: number) => candidateStarts(w, minutes).map(toInstant);

describe("candidateStarts", () => {
  it("steps every 15 minutes while the event still fits", () => {
    expect(starts(windows([{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" }]), 30)).toEqual([
      "2026-12-01T08:00:00Z",
      "2026-12-01T08:15:00Z",
      "2026-12-01T08:30:00Z",
    ]);
  });

  it.each([
    ["exactly the event's length", "09:00", 1],
    ["one minute shorter than the event", "08:59", 0],
  ])("offers a range %s", (_name, end, count) => {
    expect(starts(windows([{ start: "2026-12-01T08:00:00Z", end: `2026-12-01T${end}:00Z` }]), 60)).toHaveLength(count);
  });

  it("keeps the user's minutes when a range starts off the quarter hour", () => {
    expect(starts(windows([{ start: "2026-12-01T08:05:00Z", end: "2026-12-01T08:40:00Z" }]), 20)[1]).toBe("2026-12-01T08:20:00Z");
  });

  it("merges overlapping ranges before stepping, without duplicates", () => {
    const result = starts(
      windows([
        { start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" },
        { start: "2026-12-01T08:30:00Z", end: "2026-12-01T09:30:00Z" },
      ]),
      60,
    );
    expect(result).toEqual(["2026-12-01T08:00:00Z", "2026-12-01T08:15:00Z", "2026-12-01T08:30:00Z"]);
  });

  it("joins touching ranges of one day", () => {
    const result = starts(
      windows([
        { start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" },
        { start: "2026-12-01T09:00:00Z", end: "2026-12-01T10:00:00Z" },
      ]),
      60,
    );
    expect(result).toContain("2026-12-01T08:30:00Z");
  });

  it("joins touching ranges of two days, so an event may run over a day's end (#31 Decisions)", () => {
    const day1 = { start: "2026-11-30T22:00:00Z", end: "2026-12-01T22:00:00Z" };
    const day2 = { start: "2026-12-01T22:00:00Z", end: "2026-12-02T22:00:00Z" };
    const w: TimeWindows = [{
      start: day1.start,
      end: day2.end,
      days: [
        { ...day1, ranges: [{ start: "2026-12-01T21:00:00Z", end: day1.end }] },
        { ...day2, ranges: [{ start: day2.start, end: "2026-12-01T23:00:00Z" }] },
      ],
    }];
    expect(starts(w, 60)).toEqual([
      "2026-12-01T21:00:00Z",
      "2026-12-01T21:15:00Z",
      "2026-12-01T21:30:00Z",
      "2026-12-01T21:45:00Z",
      "2026-12-01T22:00:00Z",
    ]);
  });

  it("joins ranges of overlapping days that are not the same day", () => {
    // the tool's Tallinn day and a CSV day written in UTC (#31 Decisions: "Join overlapping days")
    const tool = { start: "2026-11-30T22:00:00Z", end: "2026-12-01T22:00:00Z" };
    const csv = { start: "2026-12-01T00:00:00Z", end: "2026-12-02T00:00:00Z" };
    const w: TimeWindows = [
      { ...tool, days: [{ ...tool, ranges: [{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z" }] }] },
      { ...csv, days: [{ ...csv, ranges: [{ start: "2026-12-01T09:00:00Z", end: "2026-12-01T10:00:00Z" }] }] },
    ];
    expect(starts(w, 120)).toEqual(["2026-12-01T08:00:00Z"]);
  });

  it("joins the same day's ranges from a tool period and a CSV period", () => {
    const day = { start: "2026-11-30T22:00:00Z", end: "2026-12-01T22:00:00Z" };
    const period = (start: string, end: string) => ({ ...day, days: [{ ...day, ranges: [{ start, end }] }] });
    const w: TimeWindows = [period("2026-12-01T08:00:00Z", "2026-12-01T09:00:00Z"), period("2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z")];
    expect(starts(w, 120)).toEqual(["2026-12-01T08:00:00Z"]);
  });

  it("offers only the slots of a range with slots, skipping slots shorter than the event", () => {
    const result = starts(
      windows([
        {
          start: "2026-12-01T08:00:00Z",
          end: "2026-12-01T12:00:00Z",
          slots: [
            { start: "2026-12-01T10:00:00Z", end: "2026-12-01T11:00:00Z" },
            { start: "2026-12-01T08:00:00Z", end: "2026-12-01T08:59:00Z" },
          ],
        },
      ]),
      60,
    );
    expect(result).toEqual(["2026-12-01T10:00:00Z"]);
  });

  it("runs across midnight UTC within a local day", () => {
    expect(starts(windows([{ start: "2026-11-30T23:30:00Z", end: "2026-12-01T00:30:00Z" }]), 60)).toEqual([
      "2026-11-30T23:30:00Z",
    ]);
  });

  it.each([
    ["the 23-hour local day of the spring change", "2026-03-28T22:00:00Z", "2026-03-29T21:00:00Z"],
    ["the 25-hour local day of the autumn change", "2026-10-24T21:00:00Z", "2026-10-25T22:00:00Z"],
  ])("accepts %s", (_name, start, end) => {
    expect(starts(windows([{ start, end }], { start, end }), 60).length).toBeGreaterThan(0);
  });

  it("accepts a day of any length, such as three days (#31 Decisions: \"Any interval\")", () => {
    const day = { start: "2026-12-01T00:00:00Z", end: "2026-12-04T00:00:00Z" };
    expect(candidateStarts(windows([{ start: "2026-12-02T23:00:00Z", end: "2026-12-03T01:00:00Z" }], day), 120)).toEqual([
      Date.parse("2026-12-02T23:00:00Z"),
    ]);
  });

  it(`allows ${MAX_STARTS} starts and rejects one more`, () => {
    // 5-minute slots, 288 per UTC day, so the 26-week cap is not reached first.
    const from = toMs("2026-12-01T00:00:00Z");
    const DAY = 86_400_000;
    const many = (count: number): TimeWindows => {
      const days = Array.from({ length: Math.ceil(count / 288) }, (_, d) => {
        const day = { start: toInstant(from + d * DAY), end: toInstant(from + (d + 1) * DAY) };
        const slots = Array.from({ length: Math.min(288, count - d * 288) }, (_, s) => ({
          start: toInstant(from + d * DAY + s * 300_000),
          end: toInstant(from + d * DAY + (s + 1) * 300_000),
        }));
        return { ...day, ranges: [{ ...day, slots }] };
      });
      return [{ start: days[0].start, end: days.at(-1)!.end, days }];
    };
    expect(candidateStarts(many(MAX_STARTS), 5)).toHaveLength(MAX_STARTS);
    expect(() => candidateStarts(many(MAX_STARTS + 1), 5)).toThrow(expect.objectContaining({ code: "too_many_starts" }));
  });

  it(`allows ${MAX_WEEKS} weeks and rejects one more`, () => {
    const mondayNoon = toMs("2026-11-30T12:00:00Z");
    const weekly = (count: number): TimeWindows =>
      Array.from({ length: count }, (_, i) => {
        const start = toInstant(mondayNoon + i * 7 * 86_400_000);
        const end = toInstant(mondayNoon + i * 7 * 86_400_000 + 3_600_000);
        return { start, end, days: [{ start, end, ranges: [{ start, end }] }] };
      });
    expect(candidateStarts(weekly(MAX_WEEKS), 60)).toHaveLength(MAX_WEEKS);
    expect(() => candidateStarts(weekly(MAX_WEEKS + 1), 60)).toThrow(expect.objectContaining({ code: "too_many_weeks" }));
  });
});

describe("weekOf", () => {
  it("starts a week on Monday 00:00 UTC", () => {
    expect(weekOf(toMs("2026-11-29T23:59:59Z"))).toBe(weekOf(toMs("2026-11-23T00:00:00Z")));
    expect(weekOf(toMs("2026-11-30T00:00:00Z"))).toBe(weekOf(toMs("2026-11-29T23:59:59Z")) + 1);
  });
});

describe("candidateStarts, cases found by the test audit", () => {
  it("clips a range that runs past its day's end at the day's end (#22 Decisions)", () => {
    // 21:00–23:00 UTC on a day that ends at 22:00 UTC: only the hour up to 22:00 is offered.
    expect(starts(windows([{ start: "2026-12-01T21:00:00Z", end: "2026-12-01T23:00:00Z" }]), 60)).toEqual([
      "2026-12-01T21:00:00Z",
    ]);
  });

  it("clips a range that starts before its day", () => {
    expect(starts(windows([{ start: "2026-11-30T21:00:00Z", end: "2026-11-30T23:00:00Z" }]), 60)).toEqual([
      "2026-11-30T22:00:00Z",
    ]);
  });

  it("clips a slot at its day's end, then checks its length", () => {
    const slot = (end: string) => windows([{ start: "2026-12-01T20:00:00Z", end, slots: [{ start: "2026-12-01T21:00:00Z", end }] }]);
    expect(starts(slot("2026-12-01T23:00:00Z"), 60)).toEqual(["2026-12-01T21:00:00Z"]);
    expect(starts(slot("2026-12-01T23:00:00Z"), 61)).toEqual([]);
  });

  it("treats a range with an empty slot list as a range without slots", () => {
    expect(starts(windows([{ start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z", slots: [] }]), 60)).toEqual([
      "2026-12-01T08:00:00Z",
    ]);
  });

  it.each([
    ["the 25-hour day of the autumn change", "2026-10-24T21:00:00Z", "2026-10-25T22:00:00Z", 97],
    ["the 23-hour day of the spring change", "2027-03-27T22:00:00Z", "2027-03-28T21:00:00Z", 89],
    ["an ordinary winter day", "2026-11-30T22:00:00Z", "2026-12-01T22:00:00Z", 93],
  ])("offers a 60-minute event every 15 minutes over %s: %i starts", (_name, start, end, count) => {
    const result = starts(windows([{ start, end }], { start, end }), 60);
    expect(result).toHaveLength(count);
    expect(result[0]).toBe(start);
    expect(toMs(result.at(-1)!)).toBe(toMs(end) - 60 * 60_000);
  });
});
