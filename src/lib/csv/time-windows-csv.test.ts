import { describe, expect, it } from "vitest";
import {
  MAX_DAYS,
  MAX_JSON_LENGTH,
  MAX_ERRORS,
  MAX_RANGES_PER_DAY,
  decodeCsv,
  parseTimeWindowsCsv,
  splitFields,
} from "./time-windows-csv";

const HEADER_HELP =
  "päis peab olema üks neist: date,start,end või period_start,period_end,day_start,day_end,range_start,range_end (nimed võivad olla ka eesti keeles)";
const csv = (...rows: string[]) => ["date,start,end", ...rows].join("\n");
const errorsOf = (text: string) => {
  const result = parseTimeWindowsCsv(text);
  if (result.ok) throw new Error("expected row errors");
  return result.errors;
};
const windowsOf = (text: string) => {
  const result = parseTimeWindowsCsv(text);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
};

describe("parseTimeWindowsCsv", () => {
  it("reads the UI's sample into one csv period of Tallinn days", () => {
    const result = windowsOf(
      "date,start,end\n2026-12-01,08:00:00Z,10:00:00Z\n2026-12-01,11:00:00Z,14:00:00Z\n2026-12-02,07:00:00Z,09:30:00Z\n",
    );
    expect(result.rows).toBe(3);
    expect(result.timeWindows).toEqual([{
      source: "csv",
      start: "2026-11-30T22:00:00Z",
      end: "2026-12-02T22:00:00Z",
      days: [
        {
          start: "2026-11-30T22:00:00Z",
          end: "2026-12-01T22:00:00Z",
          ranges: [
            { start: "2026-12-01T08:00:00Z", end: "2026-12-01T10:00:00Z" },
            { start: "2026-12-01T11:00:00Z", end: "2026-12-01T14:00:00Z" },
          ],
        },
        {
          start: "2026-12-01T22:00:00Z",
          end: "2026-12-02T22:00:00Z",
          ranges: [{ start: "2026-12-02T07:00:00Z", end: "2026-12-02T09:30:00Z" }],
        },
      ],
    }]);
  });

  it("keeps the file order as the preference, groups a day's rows and keeps overlapping rows", () => {
    const [period] = windowsOf(csv(
      "2026-12-02,07:00Z,08:00Z",
      "2026-12-01,12:00Z,13:00Z",
      "2026-12-02,06:00Z,07:00Z",
      "2026-12-01,08:00Z,13:00Z",
    )).timeWindows;
    expect(period).toMatchObject({ start: "2026-11-30T22:00:00Z", end: "2026-12-02T22:00:00Z" });
    expect(period.days.map((d) => d.start)).toEqual(["2026-12-01T22:00:00Z", "2026-11-30T22:00:00Z"]);
    expect(period.days[0].ranges.map((r) => `${r.start}–${r.end}`)).toEqual([
      "2026-12-02T07:00:00Z–2026-12-02T08:00:00Z",
      "2026-12-02T06:00:00Z–2026-12-02T07:00:00Z",
    ]);
    expect(period.days[1].ranges.map((r) => `${r.start}–${r.end}`)).toEqual([
      "2026-12-01T12:00:00Z–2026-12-01T13:00:00Z",
      "2026-12-01T08:00:00Z–2026-12-01T13:00:00Z",
    ]);
  });

  it("places a UTC date's late evening in the next Tallinn day", () => {
    const [period] = windowsOf(csv("2026-12-08,22:00Z,23:30Z")).timeWindows;
    expect(period.days[0]).toMatchObject({ start: "2026-12-08T22:00:00Z", end: "2026-12-09T22:00:00Z" });
  });

  it("accepts a range that ends exactly at Tallinn midnight and rejects one past it", () => {
    expect(windowsOf(csv("2026-12-08,20:00Z,22:00Z")).rows).toBe(1);
    expect(errorsOf(csv("2026-12-08,20:00Z,22:00:01Z"))[0].message).toMatch(/südaöö/);
    // summer: midnight is 21:00Z
    expect(windowsOf(csv("2027-06-15,19:00Z,21:00Z")).rows).toBe(1);
    expect(errorsOf(csv("2027-06-15,19:00Z,21:30Z"))[0].message).toMatch(/südaöö/);
  });

  it("uses the 23- and 25-hour Tallinn days of the daylight saving changes", () => {
    const spring = windowsOf(csv("2027-03-28,10:00Z,12:00Z")).timeWindows[0].days[0];
    expect(spring).toMatchObject({ start: "2027-03-27T22:00:00Z", end: "2027-03-28T21:00:00Z" });
    const autumn = windowsOf(csv("2027-10-31,00:00Z,01:30Z")).timeWindows[0].days[0];
    expect(autumn).toMatchObject({ start: "2027-10-30T21:00:00Z", end: "2027-10-31T22:00:00Z" });
  });

  it("accepts the first and last dates and times of the allowed range", () => {
    expect(windowsOf(csv("2000-01-01,00:00Z,00:30Z")).timeWindows[0].days[0].start).toBe("1999-12-31T22:00:00Z");
    expect(windowsOf(csv("2099-12-31,20:00Z,21:59:59Z")).rows).toBe(1);
    expect(windowsOf(csv("2028-02-29,08:00Z,09:00Z")).rows).toBe(1);
  });

  it("accepts 24:00Z only as an end", () => {
    // 24:00Z is 02:00 the next Tallinn day in winter, so only a range after Tallinn midnight fits
    expect(windowsOf(csv("2026-12-08,22:00Z,24:00Z")).timeWindows[0].days[0].ranges[0].end).toBe("2026-12-09T00:00:00Z");
    expect(errorsOf(csv("2026-12-08,24:00Z,24:00Z"))[0].message).toMatch(/ei ole olemas/);
  });

  describe("Excel-friendly input", () => {
    it.each([
      ["semicolons", "date;start;end\n2026-12-01;08:00Z;10:00Z"],
      ["Estonian header in capitals", "KUUPÄEV,Algus,LÕPP\n2026-12-01,08:00Z,10:00Z"],
      ["another column order", "start,end,date\n08:00Z,10:00Z,2026-12-01"],
      ["Windows line ends and a blank last line", "date,start,end\r\n2026-12-01,08:00Z,10:00Z\r\n\r\n"],
      ["quoted fields", '"date","start","end"\n"2026-12-01","08:00Z","10:00Z"'],
      ["spaces around fields", "date , start , end\n 2026-12-01 , 08:00Z , 10:00Z "],
      ["a BOM", "﻿date,start,end\n2026-12-01,08:00Z,10:00Z"],
      ["a lower-case z", "date,start,end\n2026-12-01,08:00z,10:00:00z"],
    ])("reads %s", (_, text) => {
      expect(windowsOf(text).rows).toBe(1);
    });
  });

  describe("row errors", () => {
    it.each([
      ["2026-12-08,10:00:00Z,08:00:00Z", "lõpp on enne algust"],
      ["2026-12-08,10:00Z,10:00Z", "lõpp peab olema hiljem kui algus"],
      ["2026-02-30,08:00Z,10:00Z", "kuupäeva 2026-02-30 ei ole kalendris"],
      ["2026-2-3,08:00Z,10:00Z", "kuupäev „2026-2-3“ ei ole kujul AAAA-KK-PP"],
      ["08.12.2026,08:00Z,10:00Z", "kuupäev „08.12.2026“ ei ole kujul AAAA-KK-PP"],
      ["1999-12-31,08:00Z,10:00Z", "kuupäev peab olema aastatel 2000–2099"],
      ["2100-01-01,08:00Z,10:00Z", "kuupäev peab olema aastatel 2000–2099"],
      ["2100-02-29,08:00Z,10:00Z", "kuupäeva 2100-02-29 ei ole kalendris"],
      ["2026-12-08,10:00,12:00", "aeg „10:00“ peab olema UTC-s, lõpus Z (näiteks 08:00:00Z); aeg „12:00“ peab olema UTC-s, lõpus Z (näiteks 08:00:00Z)"],
      ["2026-12-08,10:00+02:00,12:00Z", "aeg „10:00+02:00“ ei ole kujul TT:MM:SSZ"],
      ["2026-12-08,8:00Z,12:00Z", "aeg „8:00Z“ ei ole kujul TT:MM:SSZ"],
      ["2026-12-08,08:60Z,12:00Z", "aega „08:60Z“ ei ole olemas"],
      ["2026-12-08,08:00:60Z,12:00Z", "aega „08:00:60Z“ ei ole olemas"],
      ["2026-12-08,08:00Z", "real peab olema 3 välja, on 2"],
      ["2026-12-08,08:00Z,10:00Z,x", "real peab olema 3 välja, on 4"],
      ['2026-12-08,"08:00Z,10:00Z', "jutumärgid on paaritud"],
      ["2026-12-08,08:0\"0Z,10:00Z", "jutumärgid on paaritud"],
    ])("%s → %s", (row, message) => {
      expect(errorsOf(csv("2026-12-01,08:00Z,10:00Z", row))).toEqual([{ row: 3, message }]);
    });

    it("counts rows from the header and keeps counting blank lines", () => {
      expect(errorsOf(csv("", "2026-12-08,10:00Z,08:00Z"))).toEqual([{ row: 3, message: "lõpp on enne algust" }]);
    });

    it("reports every bad row, up to the limit", () => {
      const bad = Array.from({ length: MAX_ERRORS + 5 }, () => "2026-12-08,10:00Z,08:00Z");
      expect(errorsOf(csv(...bad.slice(0, 3))).map((e) => e.row)).toEqual([2, 3, 4]);
      expect(errorsOf(csv(...bad))).toHaveLength(MAX_ERRORS);
    });

    it.each([
      ["", { row: 1, message: "fail on tühi" }],
      ["\n \n", { row: 1, message: "fail on tühi" }],
      ["date,start,end\n", { row: 1, message: "failis on ainult päis, aegu pole" }],
      ["2026-12-01,08:00Z,10:00Z", { row: 1, message: HEADER_HELP }],
      ["date,start\n2026-12-01,08:00Z", { row: 1, message: HEADER_HELP }],
      ["date,date,end\n", { row: 1, message: HEADER_HELP }],
      ["date,start,end,slot_start\n", { row: 1, message: HEADER_HELP }],
    ])("file %j → %j", (text, error) => {
      expect(errorsOf(text)).toEqual([error]);
    });

    it("rejects a line longer than 300 characters", () => {
      expect(errorsOf(csv(`2026-12-01,08:00Z,10:00Z${" ".repeat(277)}`))[0].message).toMatch(/pikem kui 300/);
      expect(windowsOf(csv(`2026-12-01,08:00Z,10:00Z${" ".repeat(276)}`)).rows).toBe(1);
    });
  });

  describe("limits", () => {
    const dayRows = (count: number) =>
      Array.from({ length: count }, (_, i) => `${new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)},08:00Z,09:00Z`);

    it(`allows ${MAX_DAYS} days and reports the row that adds one more`, () => {
      expect(windowsOf(csv(...dayRows(MAX_DAYS))).timeWindows[0].days).toHaveLength(MAX_DAYS);
      expect(errorsOf(csv(...dayRows(MAX_DAYS + 1)))).toEqual([{ row: MAX_DAYS + 2, message: "failis on üle 200 erineva päeva" }]);
    });

    it(`allows ${MAX_RANGES_PER_DAY} ranges a day and reports the row that adds one more`, () => {
      const ranges = (count: number) =>
        Array.from({ length: count }, (_, i) => `2026-12-01,${String(6 + Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}Z,15:00Z`);
      expect(windowsOf(csv(...ranges(MAX_RANGES_PER_DAY))).timeWindows[0].days[0].ranges).toHaveLength(MAX_RANGES_PER_DAY);
      expect(errorsOf(csv(...ranges(MAX_RANGES_PER_DAY + 1)))).toEqual([
        { row: MAX_RANGES_PER_DAY + 2, message: "ühel päeval on üle 200 vahemiku" },
      ]);
    });

    const manyRanges = (count: number) => dayRows(MAX_DAYS).flatMap((row) =>
      Array.from({ length: count }, (_, i) => row.replace("08:00Z", `07:${String(i).padStart(2, "0")}Z`)));

    it("stops at the row that makes the time windows too large for a search", () => {
      const errors = errorsOf(csv(...manyRanges(25)));
      expect(errors).toHaveLength(1);
      expect(errors[0].message).toBe("failis on otsingu jaoks liiga palju aegu; jäta osa ridu välja");
      // every row before it fits: the same file cut just before that row is accepted
      const fits = windowsOf(csv(...manyRanges(25).slice(0, errors[0].row - 2)));
      expect(JSON.stringify(fits.timeWindows).length).toBeLessThanOrEqual(MAX_JSON_LENGTH);
    });

    it("never counts the JSON shorter than it is", () => {
      for (const count of [1, 5, 15]) {
        const { timeWindows } = windowsOf(csv(...manyRanges(count)));
        const days = timeWindows[0].days.length;
        const ranges = days * count;
        const counted = 48 + 40 + days * (34 + 40) + ranges * (22 + 40);
        expect(JSON.stringify(timeWindows).length).toBeLessThanOrEqual(counted);
      }
    });
  });
});

describe("splitFields", () => {
  it.each([
    ["a,b,c", ",", ["a", "b", "c"]],
    ["a;b,c", ";", ["a", "b,c"]],
    ['"a ""x""",b', ",", ['a "x"', "b"]],
    ['"a,b",c', ",", ["a,b", "c"]],
    ["a,,", ",", ["a", "", ""]],
    ['"a"x,b', ",", null],
    ['"a', ",", null],
  ])("%j with %j → %j", (line, separator, fields) => {
    expect(splitFields(line, separator)).toEqual(fields);
  });
});

describe("decodeCsv", () => {
  it("reads UTF-8 and drops its BOM", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("kuupäev,algus,lõpp")]);
    expect(decodeCsv(bytes)).toBe("kuupäev,algus,lõpp");
  });

  it("falls back to Windows-1257 for bytes that are not UTF-8", () => {
    // "kuupäev,algus,lõpp" saved by Estonian Excel: ä = E4, õ = F5
    const bytes = new Uint8Array([...Buffer.from("kuup"), 0xe4, ...Buffer.from("ev,algus,l"), 0xf5, ...Buffer.from("pp")]);
    expect(decodeCsv(bytes)).toBe("kuupäev,algus,lõpp");
    expect(decodeCsv(new Uint8Array([0xd5, 0xf5, 0xc4, 0xe4, 0xd6, 0xf6, 0xdc, 0xfc, 0xd0, 0xf0, 0xde, 0xfe]))).toBe("ÕõÄäÖöÜüŠšŽž");
  });
});
