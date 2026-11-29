import { candidateStarts } from "./candidates";
import { MINUTE, mergeSpans, overlapsAny, toMs, type Span } from "./intervals";
import { DEFAULT_COMPLEXITY_WEIGHTS, MatchError, type Interval, type MatchInput } from "./types";

export const MAX_PAIRS = 100_000;

/**
 * What the solver receives (docs/matching/solver.md), as columns of integers.
 * Pair p is room `pairRoom[p]` at start `pairStart[p]`. Starts are ascending,
 * so a start's index is its order. The best pair minimises, in this order:
 * `startClash`, −`roomFit`, the start index, `roomRank`.
 */
export type SolverProblem = {
  roomFit: number[];
  roomRank: number[];
  startClash: number[];
  pairRoom: number[];
  pairStart: number[];
};

export type BuiltProblem = {
  problem: SolverProblem;
  /** Epoch ms of every start, ascending. */
  starts: number[];
  /** `MatchInput.rooms` index of each solver room. */
  roomIndex: number[];
  /** Weight in 0–1 of each solver room, for the score. */
  roomWeight: number[];
};

const spans = (intervals: Interval[]): Span[] =>
  mergeSpans(intervals.map((i) => ({ start: toMs(i.start), end: toMs(i.end) })));

/** The complexity weight in hundredths, so that the solver gets integers. */
export const weightInHundredths = (weight: number): number => Math.round(weight * 100);

/**
 * Applies the hard constraints and drops every pair that another feasible pair
 * beats on all tiers, which never removes the optimum:
 * 1. per room, a start is kept only if its clash cost is lower than at every
 *    earlier free start of that room (same room tiers, later start);
 * 2. per start, a room is kept only if its fit is higher than that of every
 *    better-ranked room free at that start (same start tiers, worse rank).
 */
export function buildProblem(input: MatchInput): BuiltProblem {
  const duration = input.durationMinutes * MINUTE;
  // Weights are 0–1 (data model 1.1); a larger one would also give a score
  // above 1 and integers the solver cannot take.
  for (const [complexity, weight] of Object.entries(input.weights)) {
    if (!(weight >= 0 && weight <= 1)) {
      throw new MatchError("invalid_weight", `The weight of ${complexity} must be between 0 and 1, not ${weight}.`);
    }
  }
  const starts = candidateStarts(input.timeWindows, input.durationMinutes);

  const curriculumCount = input.curricula.length;
  const startClash = starts.map(() => 0);
  input.curricula.forEach((curriculum, rank) => {
    const classes = spans(curriculum.classes);
    starts.forEach((start, j) => {
      if (overlapsAny(classes, start, start + duration)) startClash[j] += curriculumCount - rank;
    });
  });

  const roomCount = input.rooms.length;
  const rooms = input.rooms.flatMap((room, rank) => {
    const weight = input.weights[room.complexity] ?? DEFAULT_COMPLEXITY_WEIGHTS[room.complexity];
    const hundredths = weightInHundredths(weight);
    const fits = input.attendees === null || room.capacity >= input.attendees;
    return fits && hundredths > 0
      ? [{ rank, weight: hundredths / 100, fit: hundredths * (roomCount - rank), busy: spans(room.busy) }]
      : [];
  });

  const lowestClashSoFar = rooms.map(() => Infinity);
  const pairRoom: number[] = [];
  const pairStart: number[] = [];
  starts.forEach((start, j) => {
    let bestFitSoFar = -1;
    rooms.forEach((room, r) => {
      if (overlapsAny(room.busy, start, start + duration)) return;
      const earliestWithThisClash = startClash[j] < lowestClashSoFar[r];
      const notOutranked = room.fit > bestFitSoFar;
      lowestClashSoFar[r] = Math.min(lowestClashSoFar[r], startClash[j]);
      bestFitSoFar = Math.max(bestFitSoFar, room.fit);
      if (earliestWithThisClash && notOutranked) {
        pairRoom.push(r);
        pairStart.push(j);
      }
    });
  });

  if (pairRoom.length > MAX_PAIRS) {
    throw new MatchError("too_many_pairs", `The search has more than ${MAX_PAIRS} possible times and rooms; choose fewer.`);
  }

  return {
    problem: {
      roomFit: rooms.map((room) => room.fit),
      roomRank: rooms.map((room) => room.rank),
      startClash,
      pairRoom,
      pairStart,
    },
    starts,
    roomIndex: rooms.map((room) => room.rank),
    roomWeight: rooms.map((room) => room.weight),
  };
}
