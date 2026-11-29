import { MINUTE, mergeSpans, toInstant, toMs } from "./intervals";
import { buildProblem } from "./problem";
import type { Solver } from "./solver";
import { MatchError, type Interval, type MatchClash, type MatchInput, type MatchResult } from "./types";

const overlaps = (i: Interval, start: number, end: number) => toMs(i.start) < end && start < toMs(i.end);

/**
 * The best time and room of a search (#22): hard constraints and pruning here,
 * the choice by the solver, then the score and the curricula that clash.
 * A solver failure or a wrong answer fails the search (#16), with no fallback.
 */
export async function match(input: MatchInput, solver: Solver): Promise<MatchResult> {
  const built = buildProblem(input);
  const { problem } = built;
  const pairCount = problem.pairRoom.length;

  const chosen = pairCount === 0 ? null : await solver.solve(problem);
  if (pairCount > 0 && !(Number.isInteger(chosen) && chosen! >= 0 && chosen! < pairCount)) {
    throw new MatchError("solver_failed", `The solver chose ${String(chosen)}, which is not one of the ${pairCount} pairs.`);
  }
  if (chosen === null) return { best: null, clashes: [] };

  const solverRoom = problem.pairRoom[chosen];
  const startIndex = problem.pairStart[chosen];
  const start = built.starts[startIndex];
  const end = start + input.durationMinutes * MINUTE;
  const room = built.roomIndex[solverRoom];

  const count = input.curricula.length;
  const totalClash = (count * (count + 1)) / 2;
  const rankFactor = (input.rooms.length - room) / input.rooms.length;
  const unclashed = totalClash === 0 ? 1 : 1 - problem.startClash[startIndex] / totalClash;
  const score = Math.round(built.roomWeight[solverRoom] * rankFactor * unclashed * 100) / 100;

  const clashes: MatchClash[] = [];
  input.curricula.forEach((curriculum, index) => {
    const byCourse = new Map<string | undefined, Interval[]>();
    for (const lesson of curriculum.classes) {
      if (overlaps(lesson, start, end)) byCourse.set(lesson.course, [...(byCourse.get(lesson.course) ?? []), lesson]);
    }
    for (const [course, lessons] of byCourse) {
      const conflicts = mergeSpans(lessons.map((l) => ({ start: toMs(l.start), end: toMs(l.end) }))).map((s) => ({
        start: toInstant(s.start),
        end: toInstant(s.end),
      }));
      clashes.push({ curriculum: index, ...(course === undefined ? {} : { course }), conflicts });
    }
  });

  return { best: { room, start: toInstant(start), end: toInstant(end), score }, clashes };
}
