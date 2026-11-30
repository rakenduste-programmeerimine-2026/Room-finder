/**
 * Europe/Tallinn wall-clock time → UTC for the ASIO adapter, the second time
 * zone boundary besides the UI (#21 Decisions: "Yes, adapter converts").
 *
 * A backend copy of the UI's converter in `src/app/_lib/time/tallinn.ts`
 * (#21 Decisions: "Backend copy"), with the same rules (#26): a local time
 * skipped by the spring change is rejected, and a time that occurs twice in
 * the autumn takes the earlier instant. Results never depend on the system
 * time zone.
 */

const TALLINN = "Europe/Tallinn";
const MINUTE = 60_000;
const DAY = 86_400_000;

/** A Tallinn calendar date: "YYYY-MM-DD". */
export type LocalDate = string;
/** A UTC instant: "YYYY-MM-DDTHH:MM:SSZ" (data model 4.5). */
export type UtcInstant = string;

const wallClock = new Intl.DateTimeFormat("en-US", {
  timeZone: TALLINN,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Tallinn's UTC offset in minutes at an instant: 120 in winter, 180 in summer. */
function offsetAt(utcMs: number): number {
  const parts = Object.fromEntries(
    wallClock.formatToParts(utcMs).map((part) => [part.type, part.value]),
  );
  const wall = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((wall - utcMs) / MINUTE);
}

/** Midnight UTC of a real calendar date, or null (for example 2026-02-30). */
function dateMs(date: LocalDate): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  const real =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day;
  return real ? ms : null;
}

/**
 * The UTC instant of a Tallinn wall-clock time given as minutes after local
 * midnight (0–1440; 1440 is the next midnight). Null for an invalid date or
 * time, or a time skipped by the spring change.
 */
export function tallinnToUtc(date: LocalDate, minutes: number): UtcInstant | null {
  const day = dateMs(date);
  if (day === null || !Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
    return null;
  }
  const wall = day + minutes * MINUTE;
  // Tallinn changes its offset at most once a day, so the offsets one day
  // either side are the only candidates. Keep those that map back to `wall`.
  const candidates = [...new Set([offsetAt(wall - DAY), offsetAt(wall + DAY)])]
    .map((offset) => wall - offset * MINUTE)
    .filter((utc) => utc + offsetAt(utc) * MINUTE === wall)
    .sort((a, b) => a - b);
  return candidates.length === 0
    ? null
    : new Date(candidates[0]).toISOString().slice(0, 19) + "Z";
}

/** A date `days` later (or earlier): addDays("2026-10-19", 6) is "2026-10-25". */
export function addDays(date: LocalDate, days: number): LocalDate {
  const day = dateMs(date);
  if (day === null) throw new RangeError(`Not a calendar date: ${date}`);
  return new Date(day + days * DAY).toISOString().slice(0, 10);
}

const tallinnCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: TALLINN,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The Tallinn calendar date of a UTC instant. */
export function tallinnDateOf(instant: UtcInstant): LocalDate {
  return tallinnCalendar.format(Date.parse(instant));
}

/** The Monday of the Tallinn week a date falls in. */
function mondayOf(date: LocalDate): LocalDate {
  const weekday = new Date(dateMs(date)!).getUTCDay(); // 0 is Sunday
  return addDays(date, -((weekday + 6) % 7));
}

/**
 * The ASIO weeks (their Tallinn Mondays) that overlap the UTC interval
 * [start, end), so the search never handles Tallinn dates itself.
 */
export function asioWeeksCovering(start: UtcInstant, end: UtcInstant): LocalDate[] {
  const from = Date.parse(start);
  const to = Date.parse(end);
  if (Number.isNaN(from) || Number.isNaN(to)) throw new RangeError(`Not an interval: ${start}–${end}`);
  if (to <= from) return [];
  const last = mondayOf(tallinnDateOf(new Date(to - 1).toISOString()));
  const weeks: LocalDate[] = [];
  for (let monday = mondayOf(tallinnDateOf(start)); monday <= last; monday = addDays(monday, 7)) {
    weeks.push(monday);
  }
  return weeks;
}

/** True for a real date that is a Monday, the first day of an ASIO week. */
export function isMonday(date: LocalDate): boolean {
  const day = dateMs(date);
  return day !== null && new Date(day).getUTCDay() === 1;
}
