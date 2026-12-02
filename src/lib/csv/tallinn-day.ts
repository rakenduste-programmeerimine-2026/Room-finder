/**
 * The Tallinn day a UTC instant falls in, as a UTC interval, for the
 * `date,start,end` CSV format (#31; data model 5.4). Days on the daylight saving
 * dates are 23 or 25 hours long. Built on the backend's Tallinn converter
 * (`src/lib/asio/tallinn.ts`), so results never depend on the system time zone.
 */
import { tallinnDateOf, tallinnToUtc } from "@/lib/asio/tallinn";
import type { Interval } from "@/lib/matching/types";

const HOUR = 3_600_000;

const pad = (n: number) => (n < 10 ? "0" : "") + n;

/**
 * "YYYY-MM-DDTHH:MM:SSZ" (data model 4.5) for years 1000–9999. Formatted by hand: about four times
 * faster than `toISOString`, which matters for a 1 MB file's 70 000 instants (#31).
 */
export function toInstant(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
}

// Tallinn's offset is whole hours, so its date changes only on a UTC hour and a
// day can be cached by it (performance analysis, #31).
const days = new Map<number, { start: number; end: number }>();
const MAX_CACHED = 10_000;

/** The Tallinn day containing the instant `ms`, as a UTC interval in ms. */
export function tallinnDayAt(ms: number): { start: number; end: number } {
  const hour = Math.floor(ms / HOUR);
  let day = days.get(hour);
  if (!day) {
    const date = tallinnDateOf(toInstant(ms));
    // Tallinn midnight always exists: the clocks change at 03:00 or 04:00 local time.
    day = { start: Date.parse(tallinnToUtc(date, 0)!), end: Date.parse(tallinnToUtc(date, 1440)!) };
    if (days.size >= MAX_CACHED) days.clear();
    days.set(hour, day);
  }
  return day;
}

/** The Tallinn day containing an instant, as UTC instants. */
export function tallinnDayOf(instant: string): Interval {
  const day = tallinnDayAt(Date.parse(instant));
  return { start: toInstant(day.start), end: toInstant(day.end) };
}
