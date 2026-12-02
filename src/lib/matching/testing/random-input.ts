/** Seeded random search inputs for property tests of the matching. Test code only. */
import { MINUTE, toInstant, toMs } from "../intervals";
import type { SolverProblem } from "../problem";
import { COMPLEXITIES, DEFAULT_COMPLEXITY_WEIGHTS, type Interval, type MatchInput, type TimeWindows } from "../types";

/** mulberry32: small, deterministic, good enough for tests. */
export function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T,>(items: readonly T[]) => items[int(0, items.length - 1)];
  return { next, int, pick };
}

const QUARTER = 15 * MINUTE;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DAY0 = toMs("2026-12-01T06:00:00Z");
/** Day 0 runs 00:00Z–24:00Z, day 1 the next. */
const MIDNIGHT0 = DAY0 - 6 * HOUR;

export function randomInput(seed: number): MatchInput {
  const r = random(seed);
  const interval = (day: number, fromQuarter: number, quarters: number): Interval => ({
    start: toInstant(DAY0 + day * 86_400_000 + fromQuarter * QUARTER),
    end: toInstant(DAY0 + day * 86_400_000 + (fromQuarter + quarters) * QUARTER),
  });
  // Busy times and classes in the day, and sometimes around midnight (#65), so starts that
  // cross midnight can clash.
  const someIntervals = (count: number) =>
    Array.from({ length: count }, () => (r.next() < 0.2 ? interval(0, r.int(60, 76), r.int(1, 8)) : interval(r.int(0, 1), r.int(0, 36), r.int(1, 8))));
  /**
   * Sometimes off the quarter hour, by minutes or by seconds (the CSV accepts HH:MM:SSZ), so the
   * 15-minute step follows a merged span's start (#65).
   */
  const offGrid = (i: Interval): Interval => {
    const shift = r.next() < 0.2 ? r.pick([5 * MINUTE, 30_000]) : 0;
    return shift ? { start: toInstant(toMs(i.start) + shift), end: i.end } : i;
  };

  const dayCount = r.int(1, 2);
  const days = [0, 1].slice(0, dayCount).map((day) => {
    const ranges: TimeWindows[number]["days"][number]["ranges"] = Array.from({ length: r.int(1, 2) }, () => {
      const range = offGrid(interval(day, r.int(0, 24), r.int(4, 16)));
      if (r.next() < 0.25) {
        const slots = Array.from({ length: r.int(1, 3) }, () => interval(day, r.int(0, 30), r.int(1, 8)));
        return { ...range, slots };
      }
      return range;
    });
    return { start: toInstant(MIDNIGHT0 + day * DAY), end: toInstant(MIDNIGHT0 + (day + 1) * DAY), ranges };
  });
  // Ranges that touch at midnight, so an event may run from one day into the next (#31 Decisions:
  // "Join overlapping days").
  if (dayCount === 2 && r.next() < 0.3) {
    days[0].ranges.push({ start: toInstant(MIDNIGHT0 + DAY - r.int(1, 6) * QUARTER), end: toInstant(MIDNIGHT0 + DAY) });
    days[1].ranges.push({ start: toInstant(MIDNIGHT0 + DAY), end: toInstant(MIDNIGHT0 + DAY + r.int(1, 6) * QUARTER) });
  }
  const timeWindows: TimeWindows = [{ start: days[0].start, end: days.at(-1)!.end, days }];
  // A second period (as from a CSV file) whose day overlaps the first period's days without being
  // one of them, written in another time zone's midnight (#31 Decisions: "Any interval").
  if (r.next() < 0.25) {
    const shifted = { start: toInstant(MIDNIGHT0 - 3 * HOUR), end: toInstant(MIDNIGHT0 + DAY - 3 * HOUR) };
    const range = interval(0, r.int(0, 50), r.int(2, 12));
    const inside = { start: toInstant(Math.max(toMs(range.start), toMs(shifted.start))), end: toInstant(Math.min(toMs(range.end), toMs(shifted.end))) };
    if (toMs(inside.end) > toMs(inside.start)) timeWindows.push({ source: "csv", ...shifted, days: [{ ...shifted, ranges: [inside] }] });
  }
  // Sometimes one "day" covering both days, as a CSV may give it (#31 Decisions: "Any interval").
  if (r.next() < 0.15) {
    const long = { start: toInstant(MIDNIGHT0), end: toInstant(MIDNIGHT0 + 2 * DAY) };
    timeWindows.push({ source: "csv", ...long, days: [{ ...long, ranges: [interval(0, r.int(40, 70), r.int(4, 40))] }] });
  }

  const weights = Object.fromEntries(
    COMPLEXITIES.filter(() => r.next() < 0.4).map((c) => [c, r.pick([0, 0.01, 0.5, 1, DEFAULT_COMPLEXITY_WEIGHTS[c]])]),
  );

  return {
    durationMinutes: r.pick([15, 30, 45, 60, 90]),
    attendees: r.next() < 0.5 ? null : r.int(5, 60),
    weights,
    timeWindows,
    rooms: Array.from({ length: r.int(1, 6) }, (_, i) => ({
      code: `R-${i}`,
      capacity: r.int(5, 60),
      complexity: r.pick(COMPLEXITIES),
      busy: someIntervals(r.int(0, 5)),
    })),
    curricula: Array.from({ length: r.int(0, 3) }, () => ({
      classes: someIntervals(r.int(0, 4)).map((c) => (r.next() < 0.3 ? { ...c, course: r.pick(["C1", "C2"]) } : c)),
    })),
  };
}

/**
 * Every start the time windows allow, written apart from candidates.ts (#65) so that the brute
 * force checks the candidate starts too: a sweep over the range edges finds the free spans (the
 * union of all ranges without slots, whatever day they are in), each walked in 15-minute steps
 * from its start; a slot offers its own start if the event fits in it. Ranges and slots are first
 * cut to their day.
 */
export function bruteForceStarts(windows: TimeWindows, durationMinutes: number): number[] {
  const duration = durationMinutes * MINUTE;
  const edges: [number, number][] = [];
  const starts = new Set<number>();
  for (const day of windows.flatMap((period) => period.days)) {
    const cut = (i: Interval) => [Math.max(toMs(i.start), toMs(day.start)), Math.min(toMs(i.end), toMs(day.end))] as const;
    for (const range of day.ranges) {
      if (range.slots?.length) {
        for (const [s, e] of range.slots.map(cut)) if (e - s >= duration) starts.add(s);
        continue;
      }
      const [s, e] = cut(range);
      if (e > s) edges.push([s, +1], [e, -1]);
    }
  }
  // Openings before closings at the same time, so touching ranges join.
  edges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let open = 0;
  let from = 0;
  for (const [at, step] of edges) {
    if (open === 0 && step > 0) from = at;
    open += step;
    if (open === 0) for (let s = from; s + duration <= at; s += QUARTER) starts.add(s);
  }
  return [...starts].sort((a, b) => a - b);
}

/**
 * The best pair by brute force over every room and start, written apart from
 * problem.ts and candidates.ts so that it checks the constraints, the pruning
 * and the candidate starts too.
 */
export function bruteForceBest(input: MatchInput): { room: number; start: string } | null {
  const duration = input.durationMinutes * MINUTE;
  const overlaps = (list: Interval[], s: number) => list.some((i) => toMs(i.start) < s + duration && s < toMs(i.end));
  const count = input.curricula.length;
  let best: { key: number[]; room: number; start: number } | null = null;
  for (const start of bruteForceStarts(input.timeWindows, input.durationMinutes)) {
    const clash = input.curricula.reduce((sum, c, k) => sum + (overlaps(c.classes, start) ? count - k : 0), 0);
    input.rooms.forEach((room, rank) => {
      const weight = Math.round((input.weights[room.complexity] ?? DEFAULT_COMPLEXITY_WEIGHTS[room.complexity]) * 100);
      if (weight === 0 || (input.attendees !== null && room.capacity < input.attendees) || overlaps(room.busy, start)) return;
      const key = [clash, -weight * (input.rooms.length - rank), start, rank];
      const tier = best ? key.findIndex((v, t) => v !== best!.key[t]) : 0;
      if (!best || (tier !== -1 && key[tier] < best.key[tier])) best = { key, room: rank, start };
    });
  }
  return best === null ? null : { room: (best as { room: number }).room, start: toInstant((best as { start: number }).start) };
}

/** The most rooms any one start keeps after pruning; at most one per complexity class. */
export function maxRoomsPerStart(problem: SolverProblem): number {
  const perStart = new Map<number, number>();
  for (const start of problem.pairStart) perStart.set(start, (perStart.get(start) ?? 0) + 1);
  return Math.max(0, ...perStart.values());
}
