// @vitest-environment node
import { describe, expect, it } from "vitest";
import { addDays, asioWeeksCovering, isMonday, tallinnDateOf, tallinnToUtc } from "./tallinn";

const hm = (h: number, m = 0) => h * 60 + m;

describe("tallinnToUtc", () => {
  it.each([
    // Winter (UTC+2) and summer (UTC+3).
    ["2026-11-09", hm(10, 15), "2026-11-09T08:15:00Z"],
    ["2026-09-07", hm(10, 15), "2026-09-07T07:15:00Z"],
    // Midnight and the end of the day.
    ["2026-11-09", 0, "2026-11-08T22:00:00Z"],
    ["2026-11-09", 1440, "2026-11-09T22:00:00Z"],
    ["2026-12-31", 1440, "2026-12-31T22:00:00Z"],
    // Autumn change, Sunday 2026-10-25: 04:00 summer → 03:00 winter.
    ["2026-10-25", hm(2, 59), "2026-10-24T23:59:00Z"],
    ["2026-10-25", hm(3, 30), "2026-10-25T00:30:00Z"], // repeated hour: earlier instant
    ["2026-10-25", hm(4), "2026-10-25T02:00:00Z"],
    ["2026-10-24", hm(10, 15), "2026-10-24T07:15:00Z"],
    ["2026-10-26", hm(10, 15), "2026-10-26T08:15:00Z"],
    // Spring change, Sunday 2027-03-28: 03:00 winter → 04:00 summer.
    ["2027-03-28", hm(2, 59), "2027-03-28T00:59:00Z"],
    ["2027-03-28", hm(4), "2027-03-28T01:00:00Z"],
    ["2027-03-29", hm(8, 15), "2027-03-29T05:15:00Z"],
  ])("%s at minute %i → %s", (date, minutes, utc) => {
    expect(tallinnToUtc(date, minutes)).toBe(utc);
  });

  it.each([
    ["2027-03-28", hm(3)], // skipped by the spring change
    ["2027-03-28", hm(3, 59)],
    ["2026-02-30", hm(10)], // not a date
    ["2026-11-9", hm(10)],
    ["2026-11-09", -1],
    ["2026-11-09", 1441],
    ["2026-11-09", 10.5],
  ])("%s at minute %d → null", (date, minutes) => {
    expect(tallinnToUtc(date, minutes)).toBeNull();
  });

  it("gives 23- and 25-hour days on the change dates", () => {
    const length = (date: string) =>
      (Date.parse(tallinnToUtc(date, 1440)!) - Date.parse(tallinnToUtc(date, 0)!)) / 3_600_000;
    expect(length("2027-03-28")).toBe(23);
    expect(length("2026-10-25")).toBe(25);
    expect(length("2026-11-09")).toBe(24);
  });
});

describe("tallinnDateOf", () => {
  it.each([
    ["2026-11-08T21:59:59Z", "2026-11-08"], // Sunday 23:59:59 in Tallinn
    ["2026-11-08T22:00:00Z", "2026-11-09"], // Monday 00:00 in Tallinn
    ["2026-07-05T21:00:00Z", "2026-07-06"], // summer: UTC+3
  ])("%s is %s in Tallinn", (instant, date) => {
    expect(tallinnDateOf(instant)).toBe(date);
  });
});

describe("asioWeeksCovering", () => {
  it.each([
    // One Tallinn week, Monday 00:00 to the next Monday 00:00.
    ["2026-11-08T22:00:00Z", "2026-11-15T22:00:00Z", ["2026-11-09"]],
    // One second earlier is still Sunday of the week before.
    ["2026-11-08T21:59:59Z", "2026-11-09T08:00:00Z", ["2026-11-02", "2026-11-09"]],
    // Ending exactly at Monday midnight does not touch the next week.
    ["2026-11-10T08:00:00Z", "2026-11-15T22:00:00Z", ["2026-11-09"]],
    // The autumn change week: Sunday 2026-10-25 is 25 hours long.
    ["2026-10-19T08:00:00Z", "2026-10-25T21:59:00Z", ["2026-10-19"]],
    ["2026-10-19T08:00:00Z", "2026-10-25T22:00:01Z", ["2026-10-19", "2026-10-26"]],
    // The spring change week: Sunday 2027-03-28 is 23 hours long.
    ["2027-03-28T20:59:00Z", "2027-03-28T21:00:01Z", ["2027-03-22", "2027-03-29"]],
    // Across the new year.
    ["2026-12-30T10:00:00Z", "2027-01-05T10:00:00Z", ["2026-12-28", "2027-01-04"]],
    // Empty and reversed intervals.
    ["2026-11-10T08:00:00Z", "2026-11-10T08:00:00Z", []],
    ["2026-11-10T09:00:00Z", "2026-11-10T08:00:00Z", []],
  ])("%s – %s → %j", (start, end, weeks) => {
    expect(asioWeeksCovering(start, end)).toEqual(weeks);
  });

  it("rejects a non-instant", () => {
    expect(() => asioWeeksCovering("soon", "2026-11-10T08:00:00Z")).toThrow(RangeError);
  });
});

describe("addDays and isMonday", () => {
  it("crosses month, year and the change dates", () => {
    expect(addDays("2026-10-19", 6)).toBe("2026-10-25");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2027-03-22", 7)).toBe("2027-03-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("rejects a non-date", () => {
    expect(() => addDays("2026-02-30", 1)).toThrow(RangeError);
  });

  it.each([
    ["2026-11-09", true],
    ["2026-11-08", false], // Sunday
    ["2026-11-10", false],
    ["2027-03-29", true],
    ["2026-02-30", false],
  ])("%s is a Monday: %s", (date, monday) => {
    expect(isMonday(date)).toBe(monday);
  });
});

describe("Tallinn edges, cases found by the test audit", () => {
  it.each([
    ["2026-10-25", 3 * 60, "2026-10-25T00:00:00Z"], // first minute of the repeated hour: the earlier instant
    ["2026-10-25", 3 * 60 + 59, "2026-10-25T00:59:00Z"], // last minute of it
    ["2026-11-09", 1439, "2026-11-09T21:59:00Z"], // last minute of a day
    ["2026-10-25", 1440, "2026-10-25T22:00:00Z"], // end of the 25-hour day
    ["2027-03-28", 1440, "2027-03-28T21:00:00Z"], // end of the 23-hour day
  ])("%s at minute %i → %s", (date, minutes, utc) => {
    expect(tallinnToUtc(date, minutes)).toBe(utc);
  });

  it.each([
    ["2026-10-24T20:59:59Z", "2026-10-24"],
    ["2026-10-24T21:00:00Z", "2026-10-25"], // midnight before the autumn change, still summer time
    ["2026-10-25T21:59:59Z", "2026-10-25"],
    ["2026-10-25T22:00:00Z", "2026-10-26"], // midnight after it, winter time
    ["2027-03-27T21:59:59Z", "2027-03-27"],
    ["2027-03-27T22:00:00Z", "2027-03-28"],
  ])("tallinnDateOf(%s) is %s", (instant, date) => {
    expect(tallinnDateOf(instant)).toBe(date);
  });

  it("rejects an interval whose end is not an instant", () => {
    expect(() => asioWeeksCovering("2026-11-10T08:00:00Z", "later")).toThrow(RangeError);
  });
});
