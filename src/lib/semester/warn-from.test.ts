import { describe, expect, it } from "vitest";
import { isValidSafeUntil, nextWarnFrom, unsetSafeUntil, warnFrom } from "./warn-from";

// Tallinn midnight in UTC: winter (UTC+2) for 1 Dec and 1 Feb, summer (UTC+3) for 1 Jul and 1 Sep.
const FEB_2027 = "2027-01-31T22:00:00Z";
const SEP_2027 = "2027-08-31T21:00:00Z";
const FEB_2028 = "2028-01-31T22:00:00Z";
const SEP_2028 = "2028-08-31T21:00:00Z";
const SEP_2026 = "2026-08-31T21:00:00Z";
const DEC_1_2026 = "2026-11-30T22:00:00Z"; // spring 2027 is safe from here
const JUL_1_2027 = "2027-06-30T21:00:00Z"; // autumn 2027 is safe from here

const second = (instant: string, s: number) => new Date(Date.parse(instant) + s * 1000).toISOString().slice(0, 19) + "Z";

describe("warnFrom without an admin date (#20 fallback)", () => {
  it.each([
    // #20 Decisions: "september 15 gets warning from today [1 Dec] on it doesn't"
    ["15 Sep 2026: spring 2027 is not safe yet", "2026-09-15T09:00:00Z", FEB_2027],
    ["the last second before 1 Dec, Tallinn", second(DEC_1_2026, -1), FEB_2027],
    ["1 Dec 00:00 Tallinn: spring is safe, autumn warns", DEC_1_2026, SEP_2027],
    ["UTC midnight on 1 Dec is already 02:00 in Tallinn", "2026-12-01T00:00:00Z", SEP_2027],
    ["inside spring", "2027-03-15T12:00:00Z", SEP_2027],
    ["the last second before 1 Jul, Tallinn", second(JUL_1_2027, -1), SEP_2027],
    ["1 Jul 00:00 Tallinn: autumn is safe, next spring warns", JUL_1_2027, FEB_2028],
    ["inside autumn", "2027-10-20T08:00:00Z", FEB_2028],
    ["00:30 on 1 Jan 2028 in Tallinn, still 2027 in UTC", "2027-12-31T22:30:00Z", SEP_2028],
    ["before 1 Jul in the same year", "2026-06-01T10:00:00Z", SEP_2026],
  ])("%s", (_name, now, expected) => {
    expect(warnFrom(now, null)).toBe(expected);
  });
});

describe("warnFrom with an admin date", () => {
  const now = "2026-12-01T10:00:00Z";

  it("uses the admin's date while it is ahead", () => {
    expect(warnFrom(now, "2027-03-31T21:00:00Z")).toBe("2027-03-31T21:00:00Z");
  });

  it("may move the warning earlier than the fallback", () => {
    expect(warnFrom(now, "2027-01-04T22:00:00Z")).toBe("2027-01-04T22:00:00Z");
  });

  it("rounds an instant inside a day down to that day's Tallinn midnight", () => {
    expect(warnFrom(now, "2027-04-10T12:34:56Z")).toBe("2027-04-09T21:00:00Z");
  });

  it("falls back on the admin's own day even before the instant given, since it counts from that day's midnight", () => {
    expect(warnFrom("2027-01-05T08:00:00Z", "2027-01-05T10:00:00Z")).toBe(SEP_2027);
  });

  it.each([
    ["has passed", "2026-11-01T22:00:00Z"],
    ["is exactly now", now],
  ])("falls back when the admin's date %s", (_name, admin) => {
    expect(warnFrom(now, admin)).toBe(SEP_2027);
  });

  it("keeps the admin's date until its last second, then falls back", () => {
    const admin = "2027-01-04T22:00:00Z";
    expect(warnFrom(second(admin, -1), admin)).toBe(admin);
    expect(warnFrom(admin, admin)).toBe(SEP_2027);
  });
});

describe("warnFrom input", () => {
  it("rejects a malformed now", () => {
    expect(() => warnFrom("tomorrow", null)).toThrow(RangeError);
  });
});

describe("nextWarnFrom", () => {
  it("reads the admin's date from its storage", async () => {
    const setting = { read: async () => "2027-05-01T21:00:00Z" };
    expect(await nextWarnFrom(setting, "2026-12-01T10:00:00Z")).toBe("2027-05-01T21:00:00Z");
  });

  it("uses the fallback while there is no storage (PLACEHOLDER #82)", async () => {
    expect(await nextWarnFrom(unsetSafeUntil, "2026-12-01T10:00:00Z")).toBe(SEP_2027);
  });
});

describe("isValidSafeUntil (#82, #102)", () => {
  const now = "2026-12-09T10:00:00Z"; // 9 December, 12:00 in Tallinn

  it.each([
    [null, true], // clears the date
    ["2026-12-09T22:00:00Z", true], // tomorrow, 00:00 in Tallinn (+02:00)
    ["2027-03-27T22:00:00Z", true], // 28 March, the day of the spring change: midnight is still +02:00
    ["2027-03-28T21:00:00Z", true], // 29 March, the first midnight at +03:00
    ["2027-10-30T21:00:00Z", true], // 31 October, the day of the autumn change: midnight is still +03:00
    ["2027-10-31T22:00:00Z", true], // 1 November, back at +02:00
    ["2026-12-08T22:00:00Z", false], // today's midnight: not after today
    ["2026-12-09T09:59:59Z", false], // a past instant
    ["2027-03-28T22:00:00Z", false], // 01:00 in Tallinn after the change, not midnight
    ["2027-01-05T00:00:00Z", false], // UTC midnight
    ["2027-01-04T22:00:00.000Z", false], // not in the instant form the app stores
    ["not a date", false],
    [42, false],
    [undefined, false],
  ])("%j: %s", (at, valid) => {
    expect(isValidSafeUntil(at, now)).toBe(valid);
  });
});
