import { describe, expect, it } from "vitest";
import { MAX_DAYS, MAX_PERIODS, parseTimeWindowsCsv } from "./time-windows-csv";

const HEADER = "period_start,period_end,day_start,day_end,range_start,range_end";
const csv = (...rows: string[]) => [HEADER, ...rows].join("\n");
const P = "2026-12-07T22:00:00Z,2026-12-11T22:00:00Z";
const D1 = "2026-12-07T22:00:00Z,2026-12-08T22:00:00Z";
const D2 = "2026-12-08T22:00:00Z,2026-12-09T22:00:00Z";

const windowsOf = (text: string) => {
  const result = parseTimeWindowsCsv(text);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
};
const errorsOf = (text: string) => {
  const result = parseTimeWindowsCsv(text);
  if (result.ok) throw new Error("expected row errors");
  return result.errors;
};

describe("nested CSV format (period, day, range per row)", () => {
  it("groups rows with the same parents and keeps the file order", () => {
    const result = windowsOf(csv(
      `${P},${D1},2026-12-08T08:00:00Z,2026-12-08T10:00:00Z`,
      `${P},${D2},2026-12-09T07:00:00Z,2026-12-09T09:30:00Z`,
      `${P},${D1},2026-12-08T11:00:00Z,2026-12-08T14:00:00Z`,
    ));
    expect(result.rows).toBe(3);
    expect(result.timeWindows).toEqual([{
      source: "csv",
      start: "2026-12-07T22:00:00Z",
      end: "2026-12-11T22:00:00Z",
      days: [
        {
          start: "2026-12-07T22:00:00Z",
          end: "2026-12-08T22:00:00Z",
          ranges: [
            { start: "2026-12-08T08:00:00Z", end: "2026-12-08T10:00:00Z" },
            { start: "2026-12-08T11:00:00Z", end: "2026-12-08T14:00:00Z" },
          ],
        },
        {
          start: "2026-12-08T22:00:00Z",
          end: "2026-12-09T22:00:00Z",
          ranges: [{ start: "2026-12-09T07:00:00Z", end: "2026-12-09T09:30:00Z" }],
        },
      ],
    }]);
  });

  it("keeps several periods, and the same day under two periods as two days", () => {
    const P2 = "2026-12-08T00:00:00Z,2026-12-20T00:00:00Z";
    const { timeWindows } = windowsOf(csv(
      `${P2},${D2},2026-12-09T08:00:00Z,2026-12-09T09:00:00Z`,
      `${P},${D2},2026-12-09T08:00:00Z,2026-12-09T09:00:00Z`,
    ));
    expect(timeWindows.map((p) => p.start)).toEqual(["2026-12-08T00:00:00Z", "2026-12-07T22:00:00Z"]);
    expect(timeWindows.map((p) => p.days.length)).toEqual([1, 1]);
  });

  it("treats periods with the same start but another end as two periods", () => {
    const { timeWindows } = windowsOf(csv(
      `${P},${D1},2026-12-08T08:00:00Z,2026-12-08T09:00:00Z`,
      `2026-12-07T22:00:00Z,2026-12-12T22:00:00Z,${D1},2026-12-08T08:00:00Z,2026-12-08T09:00:00Z`,
    ));
    expect(timeWindows).toHaveLength(2);
  });

  it("allows any day interval: across midnight, several days, and equal to its parent", () => {
    const { timeWindows } = windowsOf(csv(
      `${P},2026-12-08T20:00:00Z,2026-12-09T04:00:00Z,2026-12-08T23:00:00Z,2026-12-09T01:00:00Z`,
      `${P},${P},2026-12-07T22:00:00Z,2026-12-11T22:00:00Z`,
    ));
    expect(timeWindows[0].days.map((d) => d.end)).toEqual(["2026-12-09T04:00:00Z", "2026-12-11T22:00:00Z"]);
  });

  it("accepts Estonian names, semicolons, another column order, a space for T and times without seconds", () => {
    const text = [
      "VAHEMIKU_ALGUS;vahemiku_lõpp;päeva_algus;päeva_lõpp;perioodi_algus;perioodi_lõpp",
      "2026-12-08 08:00Z;2026-12-08T10:00z;2026-12-07T22:00Z;2026-12-08T22:00Z;2026-12-07T22:00Z;2026-12-11T22:00Z",
    ].join("\r\n");
    expect(windowsOf(text).timeWindows[0].days[0].ranges).toEqual([
      { start: "2026-12-08T08:00:00Z", end: "2026-12-08T10:00:00Z" },
    ]);
  });

  describe("row errors", () => {
    it.each([
      [`${P},2026-12-07T21:00:00Z,2026-12-08T22:00:00Z,2026-12-08T08:00:00Z,2026-12-08T09:00:00Z`, "päev ei mahu perioodi sisse"],
      [`${P},2026-12-11T00:00:00Z,2026-12-11T22:00:01Z,2026-12-11T08:00:00Z,2026-12-11T09:00:00Z`, "päev ei mahu perioodi sisse"],
      [`${P},${D1},2026-12-08T21:00:00Z,2026-12-08T23:00:00Z`, "vahemik ei mahu päeva sisse"],
      [`2026-12-11T22:00:00Z,2026-12-07T22:00:00Z,${D1},2026-12-08T08:00:00Z,2026-12-08T09:00:00Z`, "perioodi lõpp on enne algust"],
      [`${P},2026-12-08T22:00:00Z,2026-12-08T22:00:00Z,2026-12-08T22:00:00Z,2026-12-08T22:00:00Z`, "päeva lõpp peab olema hiljem kui algus; vahemiku lõpp peab olema hiljem kui algus"],
      [`${P},${D1},2026-12-08T10:00:00Z,2026-12-08T08:00:00Z`, "vahemiku lõpp on enne algust"],
      [`${P},${D1},2026-12-08T08:00:00,2026-12-08T09:00:00Z`, "aeg „08:00:00“ peab olema UTC-s, lõpus Z (näiteks 08:00:00Z)"],
      [`${P},${D1},08.12.2026 08:00Z,2026-12-08T09:00:00Z`, "aeg „08.12.2026 08:00Z“ ei ole kujul 2026-12-08T08:00:00Z"],
      [`${P},${D1},2026-12-08T08:00:00+02:00,2026-12-08T09:00:00Z`, "aeg „2026-12-08T08:00:00+02:00“ ei ole kujul 2026-12-08T08:00:00Z"],
      [`${P},${D1},2026-02-30T08:00:00Z,2026-12-08T09:00:00Z`, "kuupäeva 2026-02-30 ei ole kalendris"],
      [`${P},${D1},2026-12-08T08:00Z`, "real peab olema 6 välja, on 5"],
      [`${P},${D1},1999-12-31T23:00:00Z,2026-12-08T09:00:00Z`, "kuupäev peab olema aastatel 2000–2099"],
      [`${P},${D1},2026-12-08T08:00:00Z,2100-01-01T00:00:00Z`, "kuupäev peab olema aastatel 2000–2099"],
      [`${P},${D1},2026-12-08T08:00:00Z,2026-12-08T24:00:00Z`, "aega „24:00:00Z“ ei ole olemas"],
    ])("%s → %s", (row, message) => {
      expect(errorsOf(csv(`${P},${D1},2026-12-08T08:00:00Z,2026-12-08T09:00:00Z`, row))).toEqual([{ row: 3, message }]);
    });
  });

  it("accepts the first and last instants of the allowed years", () => {
    const span = "2000-01-01T00:00:00Z,2099-12-31T23:59:59Z";
    expect(windowsOf(csv(`${span},${span},${span}`)).timeWindows[0]).toMatchObject({
      start: "2000-01-01T00:00:00Z",
      end: "2099-12-31T23:59:59Z",
    });
  });

  it("reports a six-column header that matches no format", () => {
    expect(errorsOf("period_start,period_end,day_start,day_end,range_start,slot_end\n")).toEqual([
      { row: 1, message: expect.stringMatching(/^päis peab olema üks neist/) },
    ]);
  });

  describe("limits", () => {
    const at = (ms: number) => new Date(ms).toISOString().slice(0, 19) + "Z";
    const HOUR = 3_600_000;
    const from = Date.UTC(2027, 0, 1);

    it(`allows ${MAX_PERIODS} periods and reports the row that adds one more`, () => {
      const rows = Array.from({ length: MAX_PERIODS + 1 }, (_, i) => {
        const p = `${at(from + i * HOUR)},${at(from + (i + 1) * HOUR)}`;
        return `${p},${p},${p}`;
      });
      expect(windowsOf(csv(...rows.slice(0, MAX_PERIODS))).timeWindows).toHaveLength(MAX_PERIODS);
      expect(errorsOf(csv(...rows))).toEqual([{ row: MAX_PERIODS + 2, message: "failis on üle 50 erineva perioodi" }]);
    });

    it(`allows ${MAX_DAYS} days in one period and reports the row that adds one more`, () => {
      const period = `${at(from)},${at(from + 400 * HOUR)}`;
      const rows = Array.from({ length: MAX_DAYS + 1 }, (_, i) => {
        const d = `${at(from + i * HOUR)},${at(from + (i + 1) * HOUR)}`;
        return `${period},${d},${d}`;
      });
      expect(windowsOf(csv(...rows.slice(0, MAX_DAYS))).timeWindows[0].days).toHaveLength(MAX_DAYS);
      expect(errorsOf(csv(...rows))).toEqual([{ row: MAX_DAYS + 2, message: "ühes perioodis on üle 200 erineva päeva" }]);
    });

    it("allows 200 ranges in one day and reports the row that adds one more", () => {
      const rows = Array.from({ length: 201 }, (_, i) => `${P},${D1},${at(Date.UTC(2026, 11, 8, 6) + i * 60_000)},2026-12-08T20:00:00Z`);
      expect(windowsOf(csv(...rows.slice(0, 200))).timeWindows[0].days[0].ranges).toHaveLength(200);
      expect(errorsOf(csv(...rows))).toEqual([{ row: 202, message: "ühel päeval on üle 200 vahemiku" }]);
    });

    it("counts the JSON of every new period, day and range", () => {
      // 49 periods × 4 days × n ranges: 15 a day fits (about 200 000 characters), 20 a day does not
      const rows = (perDay: number) => {
        const list: string[] = [];
        for (let p = 0; p < 49; p++) {
          const period = `${at(from + p * 100 * HOUR)},${at(from + (p * 100 + 99) * HOUR)}`;
          for (let d = 0; d < 4; d++) {
            const start = from + (p * 100 + d * 24) * HOUR;
            for (let r = 0; r < perDay; r++) {
              list.push(`${period},${at(start)},${at(start + 24 * HOUR)},${at(start + r * 60_000)},${at(start + HOUR)}`);
            }
          }
        }
        return list;
      };
      const { timeWindows } = windowsOf(csv(...rows(15)));
      expect(JSON.stringify(timeWindows).length).toBeGreaterThan(190_000);
      expect(JSON.stringify(timeWindows).length).toBeLessThanOrEqual(240_000);
      expect(errorsOf(csv(...rows(20)))).toEqual([expect.objectContaining({ message: expect.stringMatching(/liiga palju aegu/) })]);
    });
  });
});
