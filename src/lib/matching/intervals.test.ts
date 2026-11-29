import { describe, expect, it } from "vitest";
import { mergeSpans, overlapsAny, toInstant, toMs } from "./intervals";

describe("toInstant", () => {
  it("formats whole seconds with Z and no milliseconds", () => {
    expect(toInstant(toMs("2026-12-01T08:00:00Z"))).toBe("2026-12-01T08:00:00Z");
  });

  it("crosses midnight and the year edge in UTC", () => {
    expect(toInstant(toMs("2026-12-31T23:45:00Z") + 15 * 60_000)).toBe("2027-01-01T00:00:00Z");
  });
});

describe("mergeSpans", () => {
  it("sorts and merges overlapping and touching spans, keeping separate ones", () => {
    expect(
      mergeSpans([
        { start: 50, end: 60 },
        { start: 0, end: 10 },
        { start: 10, end: 20 },
        { start: 15, end: 30 },
      ]),
    ).toEqual([
      { start: 0, end: 30 },
      { start: 50, end: 60 },
    ]);
  });

  it("returns nothing for nothing", () => {
    expect(mergeSpans([])).toEqual([]);
  });
});

describe("overlapsAny", () => {
  const busy = mergeSpans([
    { start: 10, end: 20 },
    { start: 40, end: 50 },
  ]);

  it.each([
    ["ends where a booking starts", 0, 10, false],
    ["starts where a booking ends", 20, 30, false],
    ["fits in the gap exactly", 20, 40, false],
    ["overlaps one minute at the start", 9, 11, true],
    ["overlaps one unit at the end", 49, 60, true],
    ["lies inside a booking", 12, 18, true],
    ["covers a booking", 5, 25, true],
    ["is after every booking", 50, 60, false],
  ])("%s", (_name, start, end, expected) => {
    expect(overlapsAny(busy, start, end)).toBe(expected);
  });

  it("finds nothing in an empty list", () => {
    expect(overlapsAny([], 0, 100)).toBe(false);
  });
});
