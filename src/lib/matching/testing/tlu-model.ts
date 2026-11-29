/**
 * SYNTHETIC test data for the matching. NOT REAL ASIO OR TALLINN UNIVERSITY DATA.
 *
 * Modelled on the structure of TLÜ as the project describes it (supabase/seed.sql,
 * docs/ui/mockup.md, the frontend's ASIO-like curricula): rooms in lettered
 * buildings, room groups ranked by the organiser, curricula as ASIO groups per
 * study year with courses, weekly timetables and sessional (Friday–Saturday)
 * study. Every code starts with "DEMO-", as in the seed data (UI-7), so it
 * cannot be mistaken for a real room or group.
 *
 * `hardestSemester()` is deliberately as hard as a real search could be, at the
 * caps: 200 ranked rooms, 200 ranked curricula, a 26-week semester at its cap
 * that crosses both daylight-saving changes, every day 07:00–22:00 local plus an
 * overlapping CSV period with slots, dense bookings whose gaps are mostly a
 * little too short, and a ranking that works against the complexity weights.
 * Block times, lesson lengths, room events and exam sittings follow the ASIO
 * samples in #21; densities and rates are [UNDERSTANDING], not TLÜ's real schedule.
 */
import { MINUTE, toInstant } from "../intervals";
import type { Complexity, Interval, MatchClass, MatchCurriculum, MatchInput, MatchRoom, TimeWindows } from "../types";
import { random } from "./random-input";

const DAY = 24 * 60 * MINUTE;

/** Last Sunday of a month at 01:00 UTC, when EU summer time starts (March) or ends (October). */
function changeAt(year: number, month: number): number {
  const lastDay = Date.UTC(year, month + 1, 0);
  const sunday = lastDay - new Date(lastDay).getUTCDay() * DAY;
  return sunday + 60 * MINUTE;
}

/** Europe/Tallinn offset in hours at a UTC instant: +3 in summer time, +2 otherwise. */
export function tallinnOffset(utc: number): number {
  const year = new Date(utc).getUTCFullYear();
  return utc >= changeAt(year, 2) && utc < changeAt(year, 9) ? 3 : 2;
}

/** The UTC instant of a Tallinn wall-clock time on a local date ("2026-10-25", 8 * 60 + 15). */
export function tallinn(date: string, minutes: number): number {
  const [y, m, d] = date.split("-").map(Number);
  const naive = Date.UTC(y, m - 1, d) + minutes * MINUTE;
  const guess = naive - tallinnOffset(naive) * 60 * MINUTE;
  return naive - tallinnOffset(guess) * 60 * MINUTE;
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
const span = (start: number, end: number): Interval => ({ start: toInstant(start), end: toInstant(end) });

/** Monday 2026-09-28: 26 weeks to Sunday 2027-03-28, the day summer time starts. */
export const SEMESTER_START = "2026-09-28";
export const SEMESTER_WEEKS = 26;

/** Minutes after local midnight in Tallinn of a UTC instant. */
export const localMinutes = (utc: number): number => ((((utc + tallinnOffset(utc) * 60 * MINUTE) % DAY) + DAY) % DAY) / MINUTE;

/**
 * Block starts in local minutes; a block is 90 minutes. "asio": TLÜ's grid as
 * sampled from ASIO in #21, 08:15 to 18:15 every two hours with 30-minute
 * breaks [AUDIT 10:15–18:15; 08:15 seen once]. "irregular": the first model's
 * misaligned grid [UNDERSTANDING], kept because it stresses pruning differently.
 */
export const GRIDS = { asio: [495, 615, 735, 855, 975, 1095], irregular: [495, 600, 735, 840, 945, 1050, 1155] };
type Grid = number[];
/** A lesson of `count` consecutive blocks from block `first`, with the breaks between them. */
const lessonSpan = (grid: Grid, first: number, count: number): [number, number] => [grid[first], grid[first + count - 1] + 90];

type Week = "teaching" | "exams" | "break";
/** Teaching to mid-December, a break over Christmas and New Year, exams in January, teaching again from February. */
export function weekKind(week: number): Week {
  if (week >= 12 && week <= 13) return "break";
  if (week >= 14 && week <= 17) return "exams";
  return "teaching";
}

const BUILDINGS = ["A", "M", "N", "T", "S"];

/**
 * 200 rooms in rank order. The organiser ranks the big halls first, then
 * seminar rooms, then computer classes, then meeting rooms: the opposite of how
 * easy they are to get, so higher rank and higher weight pull against each other.
 */
function rooms(r: ReturnType<typeof random>): { room: Omit<MatchRoom, "busy">; teaching: boolean }[] {
  const kinds: { count: number; complexity: Complexity; capacity: [number, number]; teaching: boolean }[] = [
    { count: 20, complexity: "university_permission", capacity: [80, 350], teaching: true },
    { count: 70, complexity: "institute_permission", capacity: [24, 60], teaching: true },
    { count: 60, complexity: "google_form", capacity: [16, 48], teaching: true },
    { count: 30, complexity: "contact_owner", capacity: [6, 40], teaching: false },
    { count: 20, complexity: "other", capacity: [10, 120], teaching: false },
  ];
  let n = 0;
  return kinds.flatMap((kind) =>
    Array.from({ length: kind.count }, () => {
      n += 1;
      const code = `DEMO-${BUILDINGS[n % BUILDINGS.length]}-${r.int(1, 6)}${String(n).padStart(2, "0")}`;
      return {
        room: { code, capacity: r.int(...kind.capacity), complexity: kind.complexity },
        teaching: kind.teaching,
      };
    }),
  );
}

/** Estonian public holidays in the semester: no teaching, almost no bookings. */
export const HOLIDAYS = new Set(["2026-12-24", "2026-12-25", "2026-12-26", "2027-01-01", "2027-02-24", "2027-03-26"]);

/** Lengths of non-class bookings in minutes, weighted towards 60–120 (sampled in #21). */
const EVENT_MINUTES = [30, 60, 60, 90, 90, 120, 120, 150, 240, 300, 480];

/**
 * A room's semester. As sampled in #21, rooms are less regular than
 * timetables: teaching blocks (each taken with the week's density), meetings
 * of 30 minutes to 8 hours mostly on :00 or :30 and sometimes on any 5
 * minutes, whole days 08:00–20:00 (for large halls in runs of 1–3 weekdays),
 * and quiet public holidays.
 */
function bookings(r: ReturnType<typeof random>, teaching: boolean, hall: boolean, grid: Grid): Interval[] {
  const busy: Interval[] = [];
  const at = (date: string, [from, to]: [number, number]) => busy.push(span(tallinn(date, from), tallinn(date, to)));
  let wholeDays = new Set<number>();
  for (let day = 0; day < SEMESTER_WEEKS * 7; day += 1) {
    const date = addDays(SEMESTER_START, day);
    const kind = weekKind(Math.floor(day / 7));
    const wd = weekday(date);
    if (wd === 0) {
      wholeDays = new Set();
      if (hall && r.next() < 0.15) {
        const first = r.int(0, 4);
        for (let d = first; d < Math.min(5, first + r.int(1, 3)); d += 1) wholeDays.add(d);
      }
    }
    if (HOLIDAYS.has(date)) {
      if (r.next() < 0.03) at(date, [600, 840]);
      continue;
    }
    if (wholeDays.has(wd) || (!hall && r.next() < 0.015)) {
      at(date, r.next() < 0.5 ? [480, 1200] : [r.int(28, 36) * 15, r.int(68, 80) * 15]);
      continue;
    }
    const density = kind === "break" ? 0.05 : kind === "exams" ? 0.45 : wd < 5 ? 0.88 : wd === 5 ? 0.6 : 0.1;
    if (teaching) grid.forEach((_, i) => r.next() < density && at(date, lessonSpan(grid, i, 1)));
    for (let m = 0; m < (teaching ? 1 : 4); m += 1) {
      if (r.next() < density) {
        const start = r.next() < 0.8 ? r.int(16, 39) * 30 : r.int(90, 252) * 5;
        at(date, [start, Math.min(start + r.pick(EVENT_MINUTES), 1320)]);
      }
    }
  }
  return busy;
}

/** How often a course meets: every week, every other week (labs), or only part of the semester. */
type Rhythm = { from: number; to: number; every: 1 | 2; offset: 0 | 1 };

function rhythm(r: ReturnType<typeof random>): Rhythm {
  const kind = r.next();
  if (kind < 0.55) return { from: r.int(0, 1), to: r.int(22, 25), every: 1, offset: 0 };
  if (kind < 0.75) return { from: r.int(0, 2), to: r.int(20, 25), every: 2, offset: r.pick([0, 1] as const) };
  if (kind < 0.9) return { from: r.int(0, 2), to: r.int(6, 11), every: 1, offset: 0 }; // first half only
  return { from: r.int(18, 20), to: r.int(23, 25), every: 1, offset: 0 }; // starts late, spring part
}

/** Blocks a lesson spans: about 45 % singles, 50 % doubles over the break, 5 % triples (#21: 8 of 15 lessons were doubles). */
function lessonLength(r: ReturnType<typeof random>): number {
  const roll = r.next();
  return roll < 0.45 ? 1 : roll < 0.95 ? 2 : 3;
}

/**
 * 200 ranked curricula: ASIO groups per study year (a curriculum is one
 * study-year group, UI-1 in #32). Each course has a weekly slot of 1–3 blocks,
 * but real timetables break the pattern, and every break can create a new
 * least-clashing moment late in the semester (#21 samples):
 * - courses meet every week, every other week, or only part of the semester;
 * - a class is cancelled (8 %), moved to another day and block of the same
 *   week (6 %), or one block longer or shorter that week (5 %); public
 *   holidays cancel it;
 * - about 30 % of groups have 1–2 teaching weeks with no classes at all;
 * - some groups have an intensive block week, every block Monday to Friday;
 * - session weeks have 2–6 sittings of 2, 3 or 4.5 hours on 1–3 days, mostly
 *   on the full hour, sometimes in parallel;
 * - guest lectures and one-off events, half on the grid, half at any quarter.
 * Classes of one group overlap when lessons share a day (parallel subgroups).
 * Daytime groups study on weekdays; sessional groups on Friday and Saturday of
 * every other week, mostly in day-filling doubles. Every fourth group has
 * chosen courses, so only those count.
 */
function curricula(r: ReturnType<typeof random>, grid: Grid): MatchCurriculum[] {
  const last = grid.length - 1;
  const lesson = (blocks: number, first: number) => ({ blocks, first: Math.min(first, last - blocks + 1) });
  return Array.from({ length: 200 }, (_, g) => {
    const sessional = g % 5 === 4;
    const days = sessional ? [4, 5] : [0, 1, 2, 3, 4];
    const pattern = Array.from({ length: sessional ? 6 : r.int(10, 18) }, () => ({
      wd: r.pick(days),
      ...(sessional && r.next() < 0.85 ? lesson(2, r.pick([1, 3])) : lesson(lessonLength(r), r.int(0, last))),
      course: `DEMO${g}.${r.int(101, 106)}`,
      rhythm: rhythm(r),
    }));
    const chosen = g % 4 === 0 ? new Set([`DEMO${g}.101`, `DEMO${g}.102`]) : null;
    const classes: MatchClass[] = [];
    const add = (date: string, [from, to]: [number, number], course: string) => {
      if (HOLIDAYS.has(date) || (chosen && !chosen.has(course))) return;
      classes.push({ ...span(tallinn(date, from), tallinn(date, to)), ...(chosen ? { course } : {}) });
    };
    const blockWeek = r.next() < 0.15 ? r.pick([3, 5, 8, 19, 22]) : -1;
    const emptyWeeks = new Set(r.next() < 0.3 ? Array.from({ length: r.int(1, 2) }, () => r.pick([1, 4, 6, 9, 10, 19, 21, 24])) : []);

    for (let week = 0; week < SEMESTER_WEEKS; week += 1) {
      const kind = weekKind(week);
      if (kind === "break" || emptyWeeks.has(week) || (sessional && week % 2 === 1)) continue;
      const date = (wd: number) => addDays(SEMESTER_START, week * 7 + wd);
      if (week === blockWeek) {
        for (let wd = 0; wd < 5; wd += 1) for (let b = 0; b < Math.min(5, grid.length); b += 1) add(date(wd), lessonSpan(grid, b, 1), `DEMO${g}.101`);
        continue;
      }
      if (kind === "exams") {
        const examDays = Array.from({ length: r.int(1, 3) }, () => r.int(0, 4));
        for (let e = r.int(2, 6); e > 0; e -= 1) {
          const from = r.next() < 0.7 ? r.int(8, 14) * 60 : r.int(32, 60) * 15;
          const day = date(r.pick(examDays));
          const length = r.pick([120, 180, 270]);
          const course = `DEMO${g}.${r.int(101, 106)}`;
          for (let copy = r.next() < 0.3 ? 2 : 1; copy > 0; copy -= 1) add(day, [from, from + length], course);
        }
        continue;
      }
      for (const l of pattern) {
        const { from, to, every, offset } = l.rhythm;
        if (week < from || week > to || (week - from) % every !== offset % every) continue;
        const roll = r.next();
        if (roll < 0.08) continue;
        let { wd, blocks, first } = l;
        if (roll < 0.14) {
          wd = r.pick(days);
          ({ blocks, first } = lesson(blocks, r.int(0, last)));
        } else if (roll < 0.19) {
          ({ blocks, first } = lesson(Math.max(1, Math.min(3, blocks + r.pick([-1, 1]))), first));
        }
        add(date(wd), lessonSpan(grid, first, blocks), l.course);
      }
      if (r.next() < 0.1) {
        const course = `DEMO${g}.${r.int(101, 106)}`;
        if (r.next() < 0.5) {
          const { blocks, first } = lesson(r.int(1, 2), r.int(0, last));
          add(date(r.pick(days)), lessonSpan(grid, first, blocks), course);
        } else {
          const from = r.int(32, 76) * 15;
          add(date(r.pick(days)), [from, from + r.int(4, 10) * 15], course);
        }
      }
    }
    return { classes };
  });
}

/**
 * "everything": every local day of the semester 07:00–22:00, plus a CSV period
 * over the weekdays that overlaps it and adds slots. "teaching-weekdays": only
 * weekdays of teaching weeks, 08:00–18:00, when timetables are densest, so
 * almost no start is free of clashes.
 */
function timeWindows(kind: Scenario["windows"]): TimeWindows {
  const day = (offset: number) => {
    const date = addDays(SEMESTER_START, offset);
    return { date, start: tallinn(date, 0), end: tallinn(addDays(date, 1), 0) };
  };
  const all = Array.from({ length: SEMESTER_WEEKS * 7 }, (_, i) => day(i));
  if (kind === "teaching-weekdays") {
    const days = all
      .filter((d, i) => weekday(d.date) < 5 && weekKind(Math.floor(i / 7)) === "teaching")
      .map((d) => ({ ...span(d.start, d.end), ranges: [span(tallinn(d.date, 480), tallinn(d.date, 1080))] }));
    return [{ source: "tool", start: days[0].start, end: days.at(-1)!.end, days }];
  }
  const tool = all.map((d) => ({ ...span(d.start, d.end), ranges: [span(tallinn(d.date, 420), tallinn(d.date, 1320))] }));
  const csv = all
    .filter((d) => weekday(d.date) < 5)
    .map((d) => ({
      ...span(d.start, d.end),
      ranges: [
        span(tallinn(d.date, 450), tallinn(d.date, 600)),
        { ...span(tallinn(d.date, 1020), tallinn(d.date, 1320)), slots: [span(tallinn(d.date, 1025), tallinn(d.date, 1115))] },
      ],
    }));
  const period = (source: "tool" | "csv", days: typeof tool) => ({ source, start: days[0].start, end: days.at(-1)!.end, days });
  return [period("tool", tool), period("csv", csv)];
}

export type Scenario = { windows: "everything" | "teaching-weekdays"; attendees: number | null; grid?: keyof typeof GRIDS };

/** The hardest realistic search; deterministic for a seed. */
export function hardestSemester(
  scenario: Scenario = { windows: "everything", attendees: 40 },
  seed = 2026,
): MatchInput {
  const r = random(seed);
  const grid = GRIDS[scenario.grid ?? "asio"];
  const ranked = rooms(r);
  return {
    durationMinutes: 90,
    attendees: scenario.attendees,
    // The organiser lowers the permission classes a little, but keeps all of them usable.
    weights: { university_permission: 0.35, institute_permission: 0.55, other: 0.2 },
    timeWindows: timeWindows(scenario.windows),
    rooms: ranked.map(({ room, teaching }) => ({
      ...room,
      busy: bookings(r, teaching, room.complexity === "university_permission", grid),
    })),
    curricula: curricula(r, grid),
  };
}
