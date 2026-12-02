/**
 * The search's server-side configuration (#23 slice 2), read from the server
 * environment, never from `.env.local` (CLAUDE.md Architecture).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { httpSolver, SOLVER_TIMEOUT_MS, type Solver } from "@/lib/matching/solver";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { SearchError } from "./search";

/**
 * CP-SAT over HTTP (#22, #45). `SOLVER_URL` wins; without it, on Vercel the solver is the same
 * deployment's `/api/solve` (`VERCEL_URL`). `SOLVER_SECRET` is a server-only Vercel secret, and
 * `VERCEL_AUTOMATION_BYPASS_SECRET` (set by Vercel when Protection Bypass for Automation is on)
 * passes Deployment Protection.
 */
export function solverFromEnv(env: Record<string, string | undefined> = process.env, timeoutMs?: number): Solver {
  const url = env.SOLVER_URL || (env.VERCEL_URL ? `https://${env.VERCEL_URL}/api/solve` : undefined);
  const secret = env.SOLVER_SECRET;
  if (!url || !secret) throw new SearchError("not_configured", "SOLVER_URL (or VERCEL_URL) or SOLVER_SECRET is not set");
  return httpSolver({ url, secret, timeoutMs, protectionBypass: env.VERCEL_AUTOMATION_BYPASS_SECRET || undefined });
}

/**
 * When solver calls stop, counted from the request's start: the ASIO deadlines (240 s, 250 s for
 * the fresh check) do not cover them, so a late fresh read plus a solve could pass the route's
 * 300 s `maxDuration`, and Vercel would end the run before it stores a result. The last 10 s are
 * left for storing it. Open to change (#23 Unconfirmed decisions).
 */
export const SOLVE_END_MS = 290_000;

/**
 * The solver, limited to the time left before `SOLVE_END_MS`: each call gets at most that much,
 * and none starts after it. Running out of time fails the search with the "deadline" message.
 */
export function solverUntil(
  startedAt: number,
  make: (timeoutMs: number) => Solver,
  options: { now?: () => number; endMs?: number } = {},
): Solver {
  const now = options.now ?? Date.now;
  const end = startedAt + (options.endMs ?? SOLVE_END_MS);
  const outOfTime = () => new SearchError("deadline", "The search ran out of time before the solver could answer");
  return {
    async solve(problem) {
      const left = end - now();
      if (left <= 0) throw outOfTime();
      try {
        return await make(Math.min(SOLVER_TIMEOUT_MS, left)).solve(problem);
      } catch (error) {
        if (now() >= end) throw outOfTime();
        throw error;
      }
    },
  };
}

/**
 * The Supabase client with the server key (#57, `src/lib/supabase/admin.ts`), for the search's
 * status, result and error. Without `SUPABASE_SECRET_KEY` in the server environment a search
 * cannot be claimed, and the run route answers 503.
 */
export function serviceClient(): SupabaseClient<Database> {
  try {
    return createAdminClient();
  } catch (error) {
    throw new SearchError("not_configured", error instanceof Error ? error.message : String(error));
  }
}
