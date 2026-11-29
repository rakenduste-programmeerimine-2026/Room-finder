import { describe, expect, it } from "vitest";
import { MAX_STARTS, MAX_WEEKS, candidateStarts, weekOf } from "../candidates";
import { mergeSpans, toInstant, toMs } from "../intervals";
import { MAX_PAIRS, buildProblem } from "../problem";
import { COMPLEXITIES } from "../types";
import { maxRoomsPerStart } from "./random-input";
import { GRIDS, SEMESTER_START, SEMESTER_WEEKS, hardestSemester, localMinutes, tallinn } from "./tlu-model";

describe("tallinn", () => {
  it.each([
    ["a summer-time day", "2026-10-24", 0, "2026-10-23T21:00:00Z"],
    ["the 25-hour day of the autumn change", "2026-10-25", 0, "2026-10-24T21:00:00Z"],
    ["the day after it, in winter time", "2026-10-26", 0, "2026-10-25T22:00:00Z"],
    ["the 23-hour day of the spring change", "2027-03-28", 0, "2027-03-27T22:00:00Z"],
    ["the day after it, in summer time", "2027-03-29", 0, "2027-03-28T21:00:00Z"],
    ["08:15 on a winter day", "2026-12-01", 8 * 60 + 15, "2026-12-01T06:15:00Z"],
  ])("converts %s", (_name, date, minutes, utc) => {
    expect(toInstant(tallinn(date, minutes))).toBe(utc);
  });
});

describe("hardestSemester", () => {
  const input = hardestSemester();
  const starts = candidateStarts(input.timeWindows, input.durationMinutes);

  it("is at the caps the search allows", () => {
    expect(input.rooms).toHaveLength(200);
    expect(input.curricula).toHaveLength(200);
    expect(new Set(starts.map(weekOf)).size).toBe(MAX_WEEKS);
    expect(starts.length).toBeGreaterThan(10_000);
    expect(starts.length).toBeLessThanOrEqual(MAX_STARTS);
  });

  it("crosses both daylight-saving changes", () => {
    const first = toMs(`${SEMESTER_START}T00:00:00Z`);
    expect(starts[0]).toBeGreaterThan(first - 86_400_000);
    expect(starts.some((s) => s > toMs("2026-10-25T01:00:00Z") && s < toMs("2026-10-26T00:00:00Z"))).toBe(true);
    expect(starts.at(-1)!).toBeGreaterThan(toMs("2027-03-28T01:00:00Z"));
    expect(SEMESTER_WEEKS).toBe(MAX_WEEKS);
  });

  it("uses only DEMO codes, so nothing looks like a real TLÜ room", () => {
    expect(input.rooms.every((room) => room.code.startsWith("DEMO-"))).toBe(true);
    expect(new Set(input.rooms.map((room) => room.code)).size).toBe(200);
  });

  it("ranks rooms against their weights, so rank and weight pull apart", () => {
    expect(input.rooms[0].complexity).toBe("university_permission");
    expect(input.rooms[199].complexity).toBe("other");
    expect(input.rooms.slice(90, 150).every((room) => room.complexity === "google_form")).toBe(true);
  });

  it.each([
    { windows: "everything", attendees: 40 },
    { windows: "everything", attendees: null },
    { windows: "teaching-weekdays", attendees: null },
    { windows: "teaching-weekdays", attendees: null, grid: "irregular" },
    { windows: "everything", attendees: 40, autumnBreak: true },
  ] as const)("keeps at most one room per complexity class at each start (%o)", (scenario) => {
    const { problem, starts: s } = buildProblem(hardestSemester(scenario));
    expect(problem.pairRoom.length).toBeGreaterThan(0);
    expect(maxRoomsPerStart(problem)).toBeLessThanOrEqual(COMPLEXITIES.length);
    expect(problem.pairRoom.length).toBeLessThanOrEqual(COMPLEXITIES.length * s.length);
  });

  const classes = input.curricula.flatMap((c) => c.classes);
  const minutes = (i: { start: string; end: string }) => (toMs(i.end) - toMs(i.start)) / 60_000;

  it("puts most classes on ASIO's :15 grid, in winter and in summer time", () => {
    const onGrid = classes.filter((c) => GRIDS.asio.includes(localMinutes(toMs(c.start))));
    expect(onGrid.length / classes.length).toBeGreaterThan(0.8);
    const summer = onGrid.find((c) => c.start < "2026-10-24");
    const winter = onGrid.find((c) => c.start > "2026-11-01");
    expect(summer && localMinutes(toMs(summer.start)) % 60).toBe(15);
    expect(winter && localMinutes(toMs(winter.start)) % 60).toBe(15);
  });

  it("has single, double and triple lessons and long exam sittings", () => {
    const lengths = new Set(classes.map(minutes));
    for (const length of [90, 210, 330, 270]) expect(lengths, `${length} minutes`).toContain(length);
  });

  it("has groups whose own classes overlap, as parallel subgroups do", () => {
    const overlapping = input.curricula.some((c) =>
      c.classes.some((a, i) => c.classes.some((b, j) => i !== j && a.start < b.end && b.start < a.end && (a.start !== b.start || a.end !== b.end))),
    );
    expect(overlapping).toBe(true);
  });

  it("has a sessional Saturday filled for six hours or more", () => {
    const saturdays = input.curricula.flatMap((c) => {
      const byDay = new Map<string, { start: number; end: number }[]>();
      for (const l of c.classes) {
        const ms = toMs(l.start);
        if (new Date(ms + 3 * 3_600_000).getUTCDay() !== 6) continue;
        const key = l.start.slice(0, 10);
        byDay.set(key, [...(byDay.get(key) ?? []), { start: ms, end: toMs(l.end) }]);
      }
      return [...byDay.values()].map((spans) => mergeSpans(spans).reduce((sum, s) => sum + (s.end - s.start) / 60_000, 0));
    });
    expect(Math.max(0, ...saturdays)).toBeGreaterThanOrEqual(360);
  });

  it("has rooms with whole days in a row and bookings of 30 minutes", () => {
    const busy = input.rooms.flatMap((r) => r.busy);
    expect(busy.some((b) => minutes(b) <= 30)).toBe(true);
    const runs = input.rooms.some((r) => {
      const whole = r.busy.filter((b) => minutes(b) >= 600).map((b) => Math.floor(toMs(b.start) / 86_400_000));
      return whole.some((d) => whole.includes(d + 1));
    });
    expect(runs).toBe(true);
  });

  it("can give every group the real autumn break after the October change", () => {
    const withBreak = hardestSemester({ windows: "everything", attendees: 40, autumnBreak: true });
    const [from, to] = [toMs("2026-10-25T21:00:00Z"), toMs("2026-11-01T22:00:00Z")];
    const inBreak = withBreak.curricula.flatMap((c) => c.classes).filter((c) => toMs(c.start) >= from && toMs(c.start) < to);
    expect(inBreak).toEqual([]);
  });

  it("spreads exam weeks over several days with up to three parallel copies", () => {
    const examStart = toMs("2027-01-04T00:00:00Z");
    const examEnd = toMs("2027-02-01T00:00:00Z");
    const spread = input.curricula.some((c) => {
      const exams = c.classes.filter((l) => toMs(l.start) >= examStart && toMs(l.start) < examEnd);
      const days = new Set(exams.map((l) => l.start.slice(0, 10)));
      const copies = Math.max(0, ...exams.map((l) => exams.filter((x) => x.start === l.start && x.end === l.end).length));
      return days.size >= 4 && copies >= 3;
    });
    expect(spread).toBe(true);
  });

  it("has block-session groups that meet in under a third of the weeks, at irregular gaps", () => {
    const sparse = input.curricula.some((c) => {
      const weeks = [...new Set(c.classes.map((l) => Math.floor((toMs(l.start) - toMs(`${SEMESTER_START}T00:00:00Z`)) / (7 * 86_400_000))))].sort((a, b) => a - b);
      const gaps = new Set(weeks.slice(1).map((w, i) => w - weeks[i]));
      return weeks.length > 2 && weeks.length < SEMESTER_WEEKS / 3 && gaps.size > 1;
    });
    expect(sparse).toBe(true);
  });

  it("puts the 100k pair cap at the bound: 5 classes × 20k starts", () => {
    expect(MAX_PAIRS).toBe(COMPLEXITIES.length * MAX_STARTS);
  });
}, 60_000);
