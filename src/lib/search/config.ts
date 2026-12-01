/**
 * The search's server-side configuration (#23 slice 2), read from the server
 * environment, never from `.env.local` (CLAUDE.md Architecture).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { httpSolver, type Solver } from "@/lib/matching/solver";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { SearchError } from "./search";

/** CP-SAT over HTTP (#22); `SOLVER_URL` and `SOLVER_SECRET` are set in Vercel (#45, #57). */
export function solverFromEnv(env: Record<string, string | undefined> = process.env): Solver {
  const url = env.SOLVER_URL;
  const secret = env.SOLVER_SECRET;
  if (!url || !secret) throw new SearchError("not_configured", "SOLVER_URL or SOLVER_SECRET is not set");
  return httpSolver({ url, secret });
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
