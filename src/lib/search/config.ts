/**
 * The search's server-side configuration (#23 slice 2), read from the server
 * environment, never from `.env.local` (CLAUDE.md Architecture).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { httpSolver, type Solver } from "@/lib/matching/solver";
import type { Database } from "@/lib/supabase/database.types";
import { SearchError } from "./search";

/**
 * PLACEHOLDER(#20): when the next semester starts, for the warning. The same
 * date as the UI's stub (`src/app/_ports/stubs.ts`) until #20 gives one source.
 */
export const NEXT_SEMESTER_START = "2027-01-31T22:00:00Z";

/** CP-SAT over HTTP (#22); `SOLVER_URL` and `SOLVER_SECRET` are set in Vercel (#45, #57). */
export function solverFromEnv(env: Record<string, string | undefined> = process.env): Solver {
  const url = env.SOLVER_URL;
  const secret = env.SOLVER_SECRET;
  if (!url || !secret) throw new SearchError("not_configured", "SOLVER_URL or SOLVER_SECRET is not set");
  return httpSolver({ url, secret });
}

/**
 * PLACEHOLDER(#57): the Supabase client with the server key comes from
 * `src/lib/supabase/admin.ts`, which the Database & quality role adds. Until
 * then a search cannot be claimed, and the run route answers 503.
 */
export function serviceClient(): SupabaseClient<Database> {
  throw new SearchError("not_configured", "The server-only Supabase client does not exist yet (#57)");
}
