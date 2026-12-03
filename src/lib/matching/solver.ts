import type { SolverProblem } from "./problem";
import { MatchError } from "./types";

/** Chooses the best pair of a problem: its index, or null when there are no pairs. */
export interface Solver {
  solve(problem: SolverProblem): Promise<number | null>;
}

/** Whether pair a beats pair b on the tiers of docs/matching/solver.md. */
function beats(p: SolverProblem, a: number, b: number): boolean {
  const keys = (i: number) => [
    p.startClash[p.pairStart[i]],
    -p.roomFit[p.pairRoom[i]],
    p.pairStart[i],
    p.roomRank[p.pairRoom[i]],
  ];
  const [ka, kb] = [keys(a), keys(b)];
  const tier = ka.findIndex((value, t) => value !== kb[t]);
  return tier !== -1 && ka[tier] < kb[tier];
}

/** Tries every pair. The test oracle and the stub adapter; never a production fallback (#16). */
export function bestByEnumeration(problem: SolverProblem): number | null {
  let best: number | null = null;
  for (let i = 0; i < problem.pairRoom.length; i += 1) {
    if (best === null || beats(problem, i, best)) best = i;
  }
  return best;
}

export const enumerationSolver: Solver = { solve: async (problem) => bestByEnumeration(problem) };

// Constant open to change (#16): the solver call, including a cold start.
export const SOLVER_TIMEOUT_MS = 15_000;

/**
 * Calls the OR-Tools CP-SAT function (`api/solve.py`). Server code only: the
 * caller reads `secret` from `SOLVER_SECRET`, which never reaches the client.
 * `protectionBypass` passes Vercel's Deployment Protection (#45).
 */
export function httpSolver(options: {
  url: string;
  secret: string;
  protectionBypass?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): Solver {
  const send = options.fetch ?? fetch;
  return {
    async solve(problem) {
      let response: Response;
      try {
        response = await send(options.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${options.secret}`,
            ...(options.protectionBypass ? { "x-vercel-protection-bypass": options.protectionBypass } : {}),
          },
          body: JSON.stringify(problem),
          signal: AbortSignal.timeout(options.timeoutMs ?? SOLVER_TIMEOUT_MS),
        });
      } catch (error) {
        throw new MatchError("solver_failed", `The solver did not answer: ${(error as Error).message}`);
      }
      const body = (await response.json().catch(() => null)) as { pair?: unknown; error?: unknown } | null;
      if (!response.ok || body === null || !("pair" in body)) {
        throw new MatchError("solver_failed", `The solver failed (HTTP ${response.status}): ${String(body?.error ?? "no answer")}`);
      }
      return body.pair as number | null;
    },
  };
}
