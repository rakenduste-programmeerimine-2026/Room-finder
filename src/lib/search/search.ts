/**
 * The search core (#23): finds the best time and room while reading as few
 * ASIO pages as it can, then checks the winner against fresh pages.
 *
 * Exact lazy evaluation: a page not read yet counts as empty, so a room is
 * free and a curriculum has no classes in that week. Those optimistic values
 * are lower bounds, so when every page the provisional winner depends on has
 * been read, it is the true optimum (proven in Lean, #23). Otherwise those
 * pages are read, topped up with the next pairs' pages so both ASIO slots are
 * busy (#23 Decisions: "Best-first, fill slots"), and the round repeats. The
 * `Solver` (CP-SAT in production) picks the winner in every round (#23
 * Decisions: "CP-SAT each round as is"); the problem is rebuilt each round.
 * Server code only; no Next.js, no database.
 */
import { asioWeeksCovering } from "@/lib/asio/tallinn";
import type { AsioBooking, AsioPort } from "@/lib/asio/types";
import { MINUTE, toInstant } from "@/lib/matching/intervals";
import { match } from "@/lib/matching/match";
import { buildProblem, type SolverProblem } from "@/lib/matching/problem";
import type { Solver } from "@/lib/matching/solver";
import { MatchError, type Complexity, type MatchInput, type MatchResult, type UtcInstant } from "@/lib/matching/types";
import { curriculumClasses, roomBusy } from "./map";

/** A ranked room as the database describes it. */
export type SearchRoom = { code: string; capacity: number; complexity: Complexity };
/** A ranked curriculum: the ASIO groups whose timetables count, and the chosen course codes (null: all). */
export type SearchCurriculum = { groups: string[]; courses: string[] | null };

export type SearchRequest = Omit<MatchInput, "rooms" | "curricula"> & {
  /** In rank order: index 0 is the most preferred room. */
  rooms: SearchRoom[];
  /** In rank order: index 0 matters most. */
  curricula: SearchCurriculum[];
};

export type SearchOutcome = {
  /** `best.room` is an index into `SearchRequest.rooms`. */
  result: MatchResult;
  /** Rounds of reading, and how often the final check made the search start over. */
  rounds: number;
  recalculations: number;
  /**
   * When the final check began to read the oldest of the winner's pages fresh (#96): the answer
   * is at least that fresh. Null when nothing fits, since nothing is checked then.
   */
  checkedAt: UtcInstant | null;
};

export type SearchErrorCode =
  | "budget_too_small"
  | "unstable"
  | "rooms_not_in_asio" // details: the room codes
  | "rooms_not_in_catalogue" // details: the room codes
  | "rooms_inactive" // every chosen room is inactive; details: the room codes
  | "curriculum_without_asio_id"
  | "not_configured"
  | "deadline"; // no time left for the solver (`solverUntil`)

export class SearchError extends Error {
  constructor(
    readonly code: SearchErrorCode,
    message: string,
    /** What the user needs to fix, such as room codes. */
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = "SearchError";
  }
}

/** The budget and the 2 recalculations come from the #21 design (#23); open to change. */
export const SEARCH_LIMITS = { budget: 150, maxRecalculations: 2 };

/**
 * Before reading anything: the fewest and the most page loads the search can
 * take, final check included. The fewest is every group and one room in one
 * week, read and then checked; the most is everything in every week, plus the
 * check, never above the budget.
 */
export function estimateFetches(
  counts: { groups: number; rooms: number; weeks: number },
  budget = SEARCH_LIMITS.budget,
): { min: number; max: number } {
  const { groups, rooms, weeks } = counts;
  if (weeks === 0 || rooms === 0) return { min: 0, max: 0 };
  const oneWeek = groups + 1;
  return { min: 2 * oneWeek, max: Math.min(budget, (groups + rooms) * weeks + oneWeek) };
}

type Key = string;
const groupKey = (group: string, monday: string): Key => `g|${group}|${monday}`;
const roomKey = (roomId: string, monday: string): Key => `r|${roomId}|${monday}`;

export async function search(
  request: SearchRequest,
  ports: { asio: AsioPort; solver: Solver; now?: () => number },
  limits = SEARCH_LIMITS,
): Promise<SearchOutcome> {
  const { asio, solver, now = Date.now } = ports;
  const duration = request.durationMinutes * MINUTE;

  // Rooms: by exact code in ASIO's room list; one ASIO does not list fails
  // the search (#23 Decisions: "Fail the search").
  const asioRooms = new Map((await asio.rooms()).map((room) => [room.code, room.id]));
  const missingRooms = request.rooms.filter((room) => !asioRooms.has(room.code)).map((room) => room.code);
  if (missingRooms.length > 0) {
    throw new SearchError("rooms_not_in_asio", `ASIO does not list ${missingRooms.join(", ")}`, missingRooms);
  }
  const rooms = request.rooms.map((room, index) => ({ ...room, id: asioRooms.get(room.code)!, index }));
  const groups = [...new Set(request.curricula.flatMap((c) => c.groups))];

  const pages = new Map<Key, AsioBooking[]>();
  const read = async (keys: Key[], fresh: boolean) => {
    const loaded = await Promise.all(
      keys.map((key) => {
        const [kind, id, monday] = key.split("|");
        return asio.week({ kind: kind === "g" ? "group" : "room", id }, monday, { fresh });
      }),
    );
    keys.forEach((key, i) => pages.set(key, loaded[i]));
  };
  // When each page's first fresh read began. The source never reads a week fresh twice in a
  // search (#23), so after a recalculation a page checked before keeps its earlier time.
  const freshSince = new Map<Key, number>();

  // The optimistic input: every page not read yet is empty.
  const weeksOf = new Map<number, string[]>();
  const weeksOfStart = (start: number) => {
    let weeks = weeksOf.get(start);
    if (!weeks) weeksOf.set(start, (weeks = asioWeeksCovering(toInstant(start), toInstant(start + duration))));
    return weeks;
  };
  const allWeeks = () => [...new Set([...weeksOf.values()].flat())];
  const optimistic = (): MatchInput => {
    const weeks = allWeeks();
    return {
      ...request,
      rooms: rooms.map((room) => ({
        code: room.code,
        capacity: room.capacity,
        complexity: room.complexity,
        busy: roomBusy(weeks.flatMap((w) => pages.get(roomKey(room.id, w)) ?? [])),
      })),
      curricula: request.curricula.map((c) => ({
        classes: curriculumClasses(
          c.groups.flatMap((g) => weeks.flatMap((w) => pages.get(groupKey(g, w)) ?? [])),
          c.courses,
        ),
      })),
    };
  };

  /** The pages one pair depends on: its week(s) for every group, and its room there. */
  const keysOf = (roomId: string, start: number): Key[] =>
    weeksOfStart(start).flatMap((w) => [...groups.map((g) => groupKey(g, w)), roomKey(roomId, w)]);

  let rounds = 0;
  let recalculations = 0;
  for (;;) {
    // Find the optimum on what has been read, reading more until it is exact.
    let outcome: { result: MatchResult; keys: Key[] };
    for (;;) {
      const input = optimistic();
      const built = buildProblem(input);
      if (rounds === 0) {
        built.starts.forEach(weeksOfStart);
        const estimate = estimateFetches({ groups: groups.length, rooms: rooms.length, weeks: allWeeks().length }, limits.budget);
        if (estimate.min > limits.budget) {
          throw new SearchError("budget_too_small", `The search needs at least ${estimate.min} ASIO pages, more than the ${limits.budget} allowed; choose fewer curricula.`);
        }
      }
      rounds++;
      const { problem, starts, roomIndex } = built;
      // The solver sees only rooms that pass the hard constraints; roomIndex maps its rooms back to ours.
      const roomOf = (pair: number) => rooms[roomIndex[problem.pairRoom[pair]]];
      const order = pairOrder(problem);
      const provisional = problem.pairRoom.length === 0 ? null : await solver.solve(problem);
      const missing = (pair: number) =>
        keysOf(roomOf(pair).id, starts[problem.pairStart[pair]]).filter((k) => !pages.has(k));

      if (provisional === null) {
        outcome = { result: await match(input, solver), keys: [] };
        break;
      }
      if (!(Number.isInteger(provisional) && provisional >= 0 && provisional < problem.pairRoom.length)) {
        throw new MatchError("solver_failed", `The solver chose ${String(provisional)}, which is not one of the ${problem.pairRoom.length} pairs.`);
      }
      const batch = missing(provisional);
      if (batch.length === 0) {
        // The winner is exact; match() scores it and lists the clashes.
        // The round already chose this pair; match() rebuilds the same problem and scores it without a second solve.
        const result = await match(input, { solve: async () => provisional });
        outcome = { result, keys: keysOf(roomOf(provisional).id, starts[problem.pairStart[provisional]]) };
        break;
      }
      // Fill both ASIO slots with the next pairs' pages (#23 Decisions).
      const wanted = batch.length + (batch.length % 2);
      for (const pair of order) {
        if (batch.length >= wanted) break;
        for (const key of missing(pair)) {
          if (batch.length < wanted && !batch.includes(key)) batch.push(key);
        }
      }
      await read(batch, false);
    }

    const best = outcome.result.best;
    if (best === null) {
      return { result: outcome.result, rounds, recalculations, checkedAt: null };
    }

    // The final check (#23 Decisions: "All winner's pages"): read them past the
    // cache; start over when the room is now booked or the clash cost rose.
    const before = clashAt(optimistic(), best.start, best.end);
    const checkStart = now();
    for (const key of outcome.keys) if (!freshSince.has(key)) freshSince.set(key, checkStart);
    await read(outcome.keys, true);
    const input = optimistic();
    const roomNowBooked = input.rooms[best.room].busy.some((b) => b.start < best.end && best.start < b.end);
    if (!roomNowBooked && clashAt(input, best.start, best.end) <= before) {
      const room = rooms[best.room].index;
      // The answer is as fresh as its oldest page (#96); the winner always has its room's page.
      const checkedAt = toInstant(Math.min(...outcome.keys.map((key) => freshSince.get(key)!)));
      return { result: { ...outcome.result, best: { ...best, room } }, rounds, recalculations, checkedAt };
    }
    if (recalculations === limits.maxRecalculations) {
      throw new SearchError("unstable", "ASIO changed while the search was checking its answer; try again in a moment.");
    }
    recalculations++;
  }
}

/** Pairs in the solver's order: clash, then fit (higher first), then start, then rank. */
function pairOrder(problem: SolverProblem): number[] {
  const key = (p: number) => [
    problem.startClash[problem.pairStart[p]],
    -problem.roomFit[problem.pairRoom[p]],
    problem.pairStart[p],
    problem.roomRank[problem.pairRoom[p]],
  ];
  return problem.pairRoom
    .map((_, p) => p)
    .sort((a, b) => {
      const [ka, kb] = [key(a), key(b)];
      const tier = ka.findIndex((v, t) => v !== kb[t]);
      return tier === -1 ? 0 : ka[tier] - kb[tier];
    });
}

/** The rank-weighted clash cost of an interval, as the matching counts it. */
function clashAt(input: MatchInput, start: string, end: string): number {
  const count = input.curricula.length;
  return input.curricula.reduce(
    (sum, curriculum, rank) => sum + (curriculum.classes.some((c) => c.start < end && start < c.end) ? count - rank : 0),
    0,
  );
}
