import { describe, expect, it } from "vitest";
import { tallinnDayOf, toInstant } from "./tallinn-day";

describe("tallinnDayOf", () => {
  it.each([
    // winter (UTC+2), around local midnight
    ["2026-12-08T08:00:00Z", "2026-12-07T22:00:00Z", "2026-12-08T22:00:00Z"],
    ["2026-12-07T22:00:00Z", "2026-12-07T22:00:00Z", "2026-12-08T22:00:00Z"],
    ["2026-12-07T21:59:59Z", "2026-12-06T22:00:00Z", "2026-12-07T22:00:00Z"],
    ["2026-12-08T23:30:00Z", "2026-12-08T22:00:00Z", "2026-12-09T22:00:00Z"],
    // summer (UTC+3)
    ["2027-06-15T12:00:00Z", "2027-06-14T21:00:00Z", "2027-06-15T21:00:00Z"],
    ["2027-06-14T21:00:00Z", "2027-06-14T21:00:00Z", "2027-06-15T21:00:00Z"],
    // spring change: 28 March 2027 has 23 hours
    ["2027-03-28T12:00:00Z", "2027-03-27T22:00:00Z", "2027-03-28T21:00:00Z"],
    ["2027-03-28T00:59:59Z", "2027-03-27T22:00:00Z", "2027-03-28T21:00:00Z"],
    // autumn change: 31 October 2027 has 25 hours
    ["2027-10-31T12:00:00Z", "2027-10-30T21:00:00Z", "2027-10-31T22:00:00Z"],
    ["2027-10-31T21:59:59Z", "2027-10-30T21:00:00Z", "2027-10-31T22:00:00Z"],
    // year edge
    ["2026-12-31T22:00:00Z", "2026-12-31T22:00:00Z", "2027-01-01T22:00:00Z"],
  ])("puts %s in the Tallinn day %s – %s", (instant, start, end) => {
    expect(tallinnDayOf(instant)).toEqual({ start, end });
  });
});

describe("toInstant", () => {
  it.each([
    [Date.UTC(2000, 0, 1), "2000-01-01T00:00:00Z"],
    [Date.UTC(2026, 11, 31, 23, 59, 59), "2026-12-31T23:59:59Z"],
    [Date.UTC(2099, 11, 31, 9, 5, 7, 999), "2099-12-31T09:05:07Z"],
  ])("formats %d as %s, like toISOString without milliseconds", (ms, text) => {
    expect(toInstant(ms)).toBe(text);
    expect(toInstant(ms)).toBe(new Date(ms).toISOString().slice(0, 19) + "Z");
  });
});
