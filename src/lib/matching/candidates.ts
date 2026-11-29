import { MINUTE, mergeSpans, toMs, type Span } from "./intervals";
import { MatchError, type TimeWindows } from "./types";

// Constants open to change (#16, #22 "Unconfirmed decisions").
export const STEP_MINUTES = 15;
export const MAX_DAY_HOURS = 25;
export const MAX_STARTS = 20_000;
export const MAX_WEEKS = 26;

const DAY = 24 * 60 * MINUTE;
const WEEK = 7 * DAY;
/** 1970-01-01 was a Thursday; shifting by 3 days makes weeks start on Monday 00:00 UTC. */
export const weekOf = (ms: number): number => Math.floor((ms + 3 * DAY) / WEEK);

/**
 * Every start time the event may take, ascending and without duplicates.
 * A range with slots offers only its slots that are at least as long as the
 * event; a range without slots offers a start every 15 minutes from its start,
 * after overlapping ranges are merged. Steps from the range start keep the
 * user's minutes; Tallinn's offset is whole hours, so UTC and local quarter
 * hours coincide.
 */
export function candidateStarts(windows: TimeWindows, durationMinutes: number): number[] {
  const duration = durationMinutes * MINUTE;
  const starts = new Set<number>();
  const add = (start: number) => {
    starts.add(start);
    if (starts.size > MAX_STARTS) {
      throw new MatchError("too_many_starts", `The times allow more than ${MAX_STARTS} start times; choose fewer days or shorter ranges.`);
    }
  };
  // Free ranges per day (keyed by the day's interval, so the same day in a tool
  // and a CSV period is one day). An event may use the union of one day's
  // ranges (data model 5.4: "the solver takes the union"), never two days.
  const freeByDay = new Map<string, Span[]>();

  for (const period of windows) {
    for (const day of period.days) {
      if (toMs(day.end) - toMs(day.start) > MAX_DAY_HOURS * 60 * MINUTE) {
        throw new MatchError("day_too_long", `A day may be at most ${MAX_DAY_HOURS} hours long.`);
      }
      const free = freeByDay.get(`${day.start}/${day.end}`) ?? [];
      freeByDay.set(`${day.start}/${day.end}`, free);
      // A range or slot is clipped to its day (#22 Decisions: "it should be
      // clipped"), at the day's UTC bounds as stored, so no event crosses them.
      const [dayStart, dayEnd] = [toMs(day.start), toMs(day.end)];
      const clip = (i: { start: string; end: string }): Span => ({
        start: Math.max(toMs(i.start), dayStart),
        end: Math.min(toMs(i.end), dayEnd),
      });
      for (const range of day.ranges) {
        if (range.slots?.length) {
          for (const slot of range.slots.map(clip)) {
            if (slot.end - slot.start >= duration) add(slot.start);
          }
        } else {
          const span = clip(range);
          if (span.end > span.start) free.push(span);
        }
      }
    }
  }

  for (const free of freeByDay.values()) {
    for (const span of mergeSpans(free)) {
      for (let start = span.start; start + duration <= span.end; start += STEP_MINUTES * MINUTE) add(start);
    }
  }

  const sorted = [...starts].sort((a, b) => a - b);
  if (new Set(sorted.map(weekOf)).size > MAX_WEEKS) {
    throw new MatchError("too_many_weeks", `The times may span at most ${MAX_WEEKS} weeks.`);
  }
  return sorted;
}
