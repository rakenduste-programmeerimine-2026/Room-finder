/**
 * The Tallinn day a UTC instant falls in, as a UTC interval (data model 5.4:
 * "a day is the user's local day expressed in UTC"), for the CSV check (#31).
 * Days on the daylight saving dates are 23 or 25 hours long. Results never
 * depend on the system time zone.
 */
import type { Interval } from "@/lib/matching/types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Tallinn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const offsetName = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Tallinn",
  timeZoneName: "longOffset",
});

// Tallinn changes its offset only on the hour (01:00 UTC), so the offset is the
// same for a whole UTC hour and can be cached by it (performance analysis, #31).
const offsets = new Map<number, number>();

/** Tallinn's UTC offset in ms at an instant: 2 h in winter, 3 h in summer. */
function offsetAt(ms: number): number {
  const hour = Math.floor(ms / HOUR);
  let offset = offsets.get(hour);
  if (offset === undefined) {
    const match = /GMT([+-])(\d{2}):(\d{2})/.exec(offsetName.format(ms));
    offset = match
      ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * HOUR + Number(match[3]) * 60_000)
      : 0;
    offsets.set(hour, offset);
  }
  return offset;
}

/**
 * Tallinn midnight of the calendar date that starts at `dateMs` (00:00 UTC).
 * Local midnight is 21:00 or 22:00 UTC the evening before, and the offset never
 * changes between 21:00 and 22:00 UTC, so the offset at 21:00 UTC is midnight's.
 */
const midnight = (dateMs: number) => dateMs - offsetAt(dateMs - 3 * HOUR);

// Tallinn's offset is whole hours, so its date also changes only on a UTC hour.
const days = new Map<number, { start: number; end: number }>();
const MAX_CACHED = 10_000;

/** The Tallinn day containing the instant `ms`, as a UTC interval in ms. */
export function tallinnDayAt(ms: number): { start: number; end: number } {
  const hour = Math.floor(ms / HOUR);
  let day = days.get(hour);
  if (!day) {
    const dateMs = Date.parse(`${calendar.format(ms)}T00:00:00Z`);
    day = { start: midnight(dateMs), end: midnight(dateMs + DAY) };
    if (days.size >= MAX_CACHED) days.clear();
    if (offsets.size >= MAX_CACHED) offsets.clear();
    days.set(hour, day);
  }
  return day;
}

const pad = (n: number) => (n < 10 ? "0" : "") + n;

/**
 * "YYYY-MM-DDTHH:MM:SSZ" (data model 4.5) for years 1000–9999. Formatted by hand: about four times
 * faster than `toISOString`, which matters for a 1 MB file's 70 000 instants (#31).
 */
export function toInstant(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
}

/** The Tallinn day containing an instant, as UTC instants. */
export function tallinnDayOf(instant: string): Interval {
  const day = tallinnDayAt(Date.parse(instant));
  return { start: toInstant(day.start), end: toInstant(day.end) };
}
