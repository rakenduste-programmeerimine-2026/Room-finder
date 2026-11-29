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
 * Class block times and densities are [UNDERSTANDING], not TLÜ's real schedule.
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
function tallinnOffset(utc: number): number {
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

/** Teaching blocks in local minutes from midnight: 90-minute classes [UNDERSTANDING]. */
const BLOCKS = [495, 600, 735, 840, 945, 1050, 1155].map((start) => [start, start + 90] as const);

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
    { count: 20, complexity: "university_permission", capacity: [80, 300], teaching: true },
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

/**
 * Teaching blocks taken with the week's density, meetings at odd times that
 * leave gaps a little too short, whole-day events (conferences, defences,
 * open days) on a few random days, and quiet public holidays.
 */
function bookings(r: ReturnType<typeof random>, teaching: boolean): Interval[] {
  const busy: Interval[] = [];
  for (let day = 0; day < SEMESTER_WEEKS * 7; day += 1) {
    const date = addDays(SEMESTER_START, day);
    const kind = weekKind(Math.floor(day / 7));
    const wd = weekday(date);
    if (HOLIDAYS.has(date)) {
      if (r.next() < 0.03) busy.push(span(tallinn(date, 600), tallinn(date, 840)));
      continue;
    }
    if (r.next() < 0.015) {
      busy.push(span(tallinn(date, r.int(28, 36) * 15), tallinn(date, r.int(68, 80) * 15)));
      continue;
    }
    const density = kind === "break" ? 0.05 : kind === "exams" ? 0.45 : wd < 5 ? 0.88 : wd === 5 ? 0.6 : 0.1;
    if (teaching) {
      for (const [start, end] of BLOCKS) if (r.next() < density) busy.push(span(tallinn(date, start), tallinn(date, end)));
    }
    // Meetings: 45–120 minutes, starting on any 5 minutes between 07:30 and 21:00.
    for (let m = 0; m < (teaching ? 1 : 4); m += 1) {
      if (r.next() < density) {
        const start = r.int(90, 252) * 5;
        busy.push(span(tallinn(date, start), tallinn(date, start + r.int(9, 24) * 5)));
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

/**
 * 200 ranked curricula: ASIO groups per study year. Each course has a weekly
 * slot, but real timetables break the pattern, and every break can create a
 * new least-clashing moment late in the semester:
 * - courses meet every week, every other week, or only part of the semester;
 * - a class is cancelled (8 %) or moved to another day and block of the same
 *   week (6 %); public holidays cancel it;
 * - some groups have an intensive block week, every block Monday to Friday;
 * - exams in January are single three-hour sittings at irregular times;
 * - guest lectures and one-off events at any quarter hour.
 * Daytime groups study on weekdays, sessional groups on Friday and Saturday of
 * every other week. Every fourth group has chosen courses, so only those count.
 */
function curricula(r: ReturnType<typeof random>): MatchCurriculum[] {
  return Array.from({ length: 200 }, (_, g) => {
    const sessional = g % 5 === 4;
    const days = sessional ? [4, 5] : [0, 1, 2, 3, 4];
    const pattern = Array.from({ length: sessional ? 9 : r.int(10, 18) }, () => ({
      wd: r.pick(days),
      block: r.int(0, BLOCKS.length - 1),
      course: `DEMO${g}.${r.int(101, 106)}`,
      rhythm: rhythm(r),
    }));
    const chosen = g % 4 === 0 ? new Set([`DEMO${g}.101`, `DEMO${g}.102`]) : null;
    const counts = (course: string) => !chosen || chosen.has(course);
    const classes: MatchClass[] = [];
    const add = (date: string, from: number, to: number, course: string) => {
      if (HOLIDAYS.has(date) || !counts(course)) return;
      classes.push({ ...span(tallinn(date, from), tallinn(date, to)), ...(chosen ? { course } : {}) });
    };
    const blockWeek = r.next() < 0.15 ? r.pick([3, 5, 8, 19, 22]) : -1;

    for (let week = 0; week < SEMESTER_WEEKS; week += 1) {
      const kind = weekKind(week);
      if (kind === "break" || (sessional && week % 2 === 1)) continue;
      const date = (wd: number) => addDays(SEMESTER_START, week * 7 + wd);
      if (week === blockWeek) {
        for (let wd = 0; wd < 5; wd += 1) for (const [from, to] of BLOCKS.slice(0, 5)) add(date(wd), from, to, `DEMO${g}.101`);
        continue;
      }
      if (kind === "exams") {
        for (let e = r.int(0, 2); e > 0; e -= 1) {
          const from = r.int(36, 64) * 15;
          add(date(r.int(0, 4)), from, from + 180, `DEMO${g}.${r.int(101, 106)}`);
        }
        continue;
      }
      for (const lesson of pattern) {
        const { from, to, every, offset } = lesson.rhythm;
        if (week < from || week > to || (week - from) % every !== offset % every) continue;
        const roll = r.next();
        if (roll < 0.08) continue;
        const [wd, block] = roll < 0.14 ? [r.pick(days), r.int(0, BLOCKS.length - 1)] : [lesson.wd, lesson.block];
        add(date(wd), BLOCKS[block][0], BLOCKS[block][1], lesson.course);
      }
      if (r.next() < 0.1) {
        const from = r.int(32, 76) * 15;
        add(date(r.pick(days)), from, from + r.int(4, 10) * 15, `DEMO${g}.${r.int(101, 106)}`);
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

export type Scenario = { windows: "everything" | "teaching-weekdays"; attendees: number | null };

/** The hardest realistic search; deterministic for a seed. */
export function hardestSemester(
  scenario: Scenario = { windows: "everything", attendees: 40 },
  seed = 2026,
): MatchInput {
  const r = random(seed);
  const ranked = rooms(r);
  return {
    durationMinutes: 90,
    attendees: scenario.attendees,
    // The organiser lowers the permission classes a little, but keeps all of them usable.
    weights: { university_permission: 0.35, institute_permission: 0.55, other: 0.2 },
    timeWindows: timeWindows(scenario.windows),
    rooms: ranked.map(({ room, teaching }) => ({ ...room, busy: bookings(r, teaching) })),
    curricula: curricula(r),
  };
}
