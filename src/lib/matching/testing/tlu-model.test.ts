import { describe, expect, it } from "vitest";
import { MAX_STARTS, MAX_WEEKS, candidateStarts, weekOf } from "../candidates";
import { mergeSpans, toInstant, toMs } from "../intervals";
import { MAX_PAIRS, buildProblem } from "../problem";
import { bestByEnumeration } from "../solver";
import { COMPLEXITIES } from "../types";
import { maxRoomsPerStart } from "./random-input";
import { GRIDS, SEMESTER_START, SEMESTER_WEEKS, hardestSemester, localMinutes, tallinn, tallinnOffset } from "./tlu-model";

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
    { windows: "everything", attendees: 40, springBreak: true },
    { windows: "round-the-clock", attendees: 40 },
  ] as const)("keeps at most one room per complexity class at each start (%o)", (scenario) => {
    const { problem, starts: s } = buildProblem(hardestSemester(scenario));
    expect(problem.pairRoom.length).toBeGreaterThan(0);
    expect(maxRoomsPerStart(problem)).toBeLessThanOrEqual(COMPLEXITIES.length);
    expect(problem.pairRoom.length).toBeLessThanOrEqual(COMPLEXITIES.length * s.length);
  });

  it("has CSV days equal to the tool's and others that are not, a pair touching at UTC midnight, and long weekend days (#65)", () => {
    const [tool, csv] = input.timeWindows;
    const toolDays = new Set(tool.days.map((d) => `${d.start}/${d.end}`));
    expect(csv.days.some((d) => toolDays.has(`${d.start}/${d.end}`))).toBe(true);
    expect(csv.days.some((d) => !toolDays.has(`${d.start}/${d.end}`))).toBe(true);
    expect(csv.days.some((d) => toMs(d.end) - toMs(d.start) > 25 * 3_600_000)).toBe(true);
    // A start whose event runs over UTC midnight, from Thursday's 22–24 Z into Friday's 00–01 Z.
    const duration = input.durationMinutes * 60_000;
    const crossing = starts.filter((s) => new Date(s).getUTCDate() !== new Date(s + duration - 1).getUTCDate());
    expect(crossing.length).toBeGreaterThan(0);
  });

  describe("round-the-clock", () => {
    const night = hardestSemester({ windows: "round-the-clock", attendees: 40 });
    const all = candidateStarts(night.timeWindows, night.durationMinutes);

    it("has bookings and classes across local midnight, which starts across midnight run into", () => {
      const acrossMidnight = (i: { start: string; end: string }) => localMinutes(toMs(i.start)) > localMinutes(toMs(i.end) - 1);
      const lateBusy = night.rooms.flatMap((room) => room.busy).filter(acrossMidnight);
      const lateClasses = night.curricula.flatMap((c) => c.classes).filter(acrossMidnight);
      expect(lateBusy.length).toBeGreaterThan(100);
      expect(lateClasses.length).toBeGreaterThan(10);
      // Some start whose event crosses midnight overlaps a late class, so its clash cost is not zero.
      const late = all.filter((s) => localMinutes(s) > 1440 - night.durationMinutes);
      expect(late.some((s) => lateClasses.some((c) => toMs(c.start) < s + night.durationMinutes * 60_000 && s < toMs(c.end)))).toBe(true);
    });

    it("comes close to the start cap, still within it", () => {
      expect(all.length).toBeGreaterThan(17_000);
      expect(all.length).toBeLessThanOrEqual(MAX_STARTS);
    });

    it("has events across local midnight and starts inside both daylight-saving change hours", () => {
      const acrossMidnight = all.some((s) => localMinutes(s) > 1440 - night.durationMinutes);
      expect(acrossMidnight).toBe(true);
      // 25 October 2026: 03:00–04:00 local happens twice (00:00–02:00 Z); 28 March 2027: it is skipped at 01:00 Z.
      expect(all.some((s) => s >= toMs("2026-10-25T00:00:00Z") && s < toMs("2026-10-25T01:00:00Z"))).toBe(true);
      expect(all.some((s) => s >= toMs("2026-10-25T01:00:00Z") && s < toMs("2026-10-25T02:00:00Z"))).toBe(true);
      expect(all).toContain(toMs("2027-03-28T01:00:00Z"));
    });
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

  it("has single to 4-block lessons, odd lengths and long exam sittings", () => {
    const lengths = new Set(classes.map(minutes));
    for (const length of [90, 210, 330, 450, 150, 270]) expect(lengths, `${length} minutes`).toContain(length);
  });

  it("starts some daytime groups' weekday classes off the grid after 17:00, not on the full hour", () => {
    // Daytime groups are those that are neither block-session (g % 5 === 3) nor
    // weekend (g % 5 === 4) groups; consultations start on the full hour.
    const daytime = input.curricula.filter((_, g) => g % 5 < 3).flatMap((c) => c.classes);
    const late = daytime.filter((c) => {
      const local = localMinutes(toMs(c.start));
      return local > 17 * 60 && local % 60 !== 0 && !GRIDS.asio.includes(local);
    });
    expect(late.length).toBeGreaterThan(0);
  });

  it("has groups whose own classes overlap, as parallel subgroups do", () => {
    const overlapping = input.curricula.some((c) =>
      c.classes.some((a, i) => c.classes.some((b, j) => i !== j && a.start < b.end && b.start < a.end && (a.start !== b.start || a.end !== b.end))),
    );
    expect(overlapping).toBe(true);
  });

  const weekOfSemester = (iso: string) => Math.floor((toMs(iso) - toMs(`${SEMESTER_START}T00:00:00Z`)) / (7 * 86_400_000));
  const isSunday = (iso: string) => new Date(toMs(iso) + tallinnOffset(toMs(iso)) * 3_600_000).getUTCDay() === 0;

  it("has a sessional Sunday filled for six hours or more", () => {
    const sundays = input.curricula.flatMap((c) => {
      const byDay = new Map<string, { start: number; end: number }[]>();
      for (const l of c.classes) {
        if (!isSunday(l.start)) continue;
        const key = l.start.slice(0, 10);
        byDay.set(key, [...(byDay.get(key) ?? []), { start: toMs(l.start), end: toMs(l.end) }]);
      }
      return [...byDay.values()].map((spans) => mergeSpans(spans).reduce((sum, s) => sum + (s.end - s.start) / 60_000, 0));
    });
    expect(Math.max(0, ...sundays)).toBeGreaterThanOrEqual(360);
  });

  it("has groups with Sunday classes in under a third of the weeks", () => {
    const some = input.curricula.some((c) => {
      const weeks = new Set(c.classes.filter((l) => isSunday(l.start)).map((l) => weekOfSemester(l.start)));
      return weeks.size > 1 && weeks.size < SEMESTER_WEEKS / 3;
    });
    expect(some).toBe(true);
  });

  it("has shared lectures: one interval under two chosen courses", () => {
    const shared = input.curricula.some((c) =>
      c.classes.some((a, i) => c.classes.some((b, j) => i < j && a.start === b.start && a.end === b.end && a.course && b.course && a.course !== b.course)),
    );
    expect(shared).toBe(true);
  });

  it("keeps bookings without a course code in curricula with chosen courses", () => {
    // Every fourth curriculum has chosen courses (g % 4 === 0); its other classes carry a course.
    const chosen = input.curricula.filter((_, g) => g % 4 === 0 && g !== 1);
    expect(chosen.some((c) => c.classes.some((l) => l.course === undefined))).toBe(true);
    expect(chosen.some((c) => c.classes.some((l) => l.course !== undefined))).toBe(true);
  });

  it("has a highly ranked curriculum with no classes at all", () => {
    expect(input.curricula.findIndex((c) => c.classes.length === 0)).toBe(1);
  });

  it("has rooms with the same booking twice, as when two courses share a room", () => {
    const twice = input.rooms.some((r) => r.busy.some((a, i) => r.busy.some((b, j) => i < j && a.start === b.start && a.end === b.end)));
    expect(twice).toBe(true);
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

  it("can give every group a spring break in the week of the March change", () => {
    const withBreak = hardestSemester({ windows: "everything", attendees: 40, springBreak: true });
    const [from, to] = [toMs("2027-03-21T22:00:00Z"), toMs("2027-03-28T21:00:00Z")];
    const inBreak = withBreak.curricula.flatMap((c) => c.classes).filter((c) => toMs(c.start) >= from && toMs(c.start) < to);
    expect(inBreak).toEqual([]);
    const teaching = input.curricula.flatMap((c) => c.classes).filter((c) => toMs(c.start) >= from && toMs(c.start) < to);
    expect(teaching.length).toBeGreaterThan(0); // the default keeps it a teaching week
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

  it("makes the clash cost decide on teaching weekdays: no start is free of classes", () => {
    for (const seed of [2026, 1, 7]) {
      const { problem } = buildProblem(hardestSemester({ windows: "teaching-weekdays", attendees: null }, seed));
      const best = bestByEnumeration(problem)!;
      expect(Math.min(...problem.startClash), `seed ${seed}`).toBeGreaterThan(0);
      expect(problem.startClash[problem.pairStart[best]], `seed ${seed}`).toBe(Math.min(...problem.startClash));
      expect(problem.pairStart[best], `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it("moves the answer into the spring break when there is one", () => {
    const answer = (springBreak: boolean) => {
      const { problem, starts } = buildProblem(hardestSemester({ windows: "teaching-weekdays", attendees: 40, springBreak }));
      const best = bestByEnumeration(problem)!;
      return { clash: problem.startClash[problem.pairStart[best]], start: starts[problem.pairStart[best]] };
    };
    const [without, withBreak] = [answer(false), answer(true)];
    expect(without.clash).toBeGreaterThan(0);
    expect(withBreak.clash).toBe(0);
    expect(withBreak.start).toBeGreaterThanOrEqual(toMs("2027-03-21T22:00:00Z"));
  });

  it("gives Sunday starts a clash cost where weekend sessions meet", () => {
    const { problem, starts: s } = buildProblem(input);
    const sundayClash = s.filter((start, j) => isSunday(toInstant(start)) && problem.startClash[j] > 0);
    expect(sundayClash.length).toBeGreaterThan(0);
  });

  it("puts the 100k pair cap at the bound: 5 classes × 20k starts", () => {
    expect(MAX_PAIRS).toBe(COMPLEXITIES.length * MAX_STARTS);
  });
}, 60_000);
