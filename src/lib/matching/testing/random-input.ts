/** Seeded random search inputs for property tests of the matching. Test code only. */
import { candidateStarts } from "../candidates";
import { MINUTE, toInstant, toMs } from "../intervals";
import type { SolverProblem } from "../problem";
import { COMPLEXITIES, DEFAULT_COMPLEXITY_WEIGHTS, type Interval, type MatchInput } from "../types";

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
const DAY0 = toMs("2026-12-01T06:00:00Z");

export function randomInput(seed: number): MatchInput {
  const r = random(seed);
  const interval = (day: number, fromQuarter: number, quarters: number): Interval => ({
    start: toInstant(DAY0 + day * 86_400_000 + fromQuarter * QUARTER),
    end: toInstant(DAY0 + day * 86_400_000 + (fromQuarter + quarters) * QUARTER),
  });
  const someIntervals = (count: number) =>
    Array.from({ length: count }, () => interval(r.int(0, 1), r.int(0, 36), r.int(1, 8)));

  const days = [0, 1].slice(0, r.int(1, 2)).map((day) => {
    const ranges = Array.from({ length: r.int(1, 2) }, () => {
      const range = interval(day, r.int(0, 24), r.int(4, 16));
      if (r.next() < 0.25) {
        const slots = Array.from({ length: r.int(1, 3) }, () => interval(day, r.int(0, 30), r.int(1, 8)));
        return { ...range, slots };
      }
      return range;
    });
    const dayStart = toInstant(DAY0 - 6 * 3_600_000 + day * 86_400_000);
    const dayEnd = toInstant(DAY0 + 18 * 3_600_000 + day * 86_400_000);
    return { start: dayStart, end: dayEnd, ranges };
  });

  const weights = Object.fromEntries(
    COMPLEXITIES.filter(() => r.next() < 0.4).map((c) => [c, r.pick([0, 0.01, 0.5, 1, DEFAULT_COMPLEXITY_WEIGHTS[c]])]),
  );

  return {
    durationMinutes: r.pick([15, 30, 45, 60, 90]),
    attendees: r.next() < 0.5 ? null : r.int(5, 60),
    weights,
    timeWindows: [{ start: days[0].start, end: days.at(-1)!.end, days }],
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
 * The best pair by brute force over every room and start, written apart from
 * problem.ts so that it checks the constraints and the pruning too.
 */
export function bruteForceBest(input: MatchInput): { room: number; start: string } | null {
  const duration = input.durationMinutes * MINUTE;
  const overlaps = (list: Interval[], s: number) => list.some((i) => toMs(i.start) < s + duration && s < toMs(i.end));
  const count = input.curricula.length;
  let best: { key: number[]; room: number; start: number } | null = null;
  for (const start of candidateStarts(input.timeWindows, input.durationMinutes)) {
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
