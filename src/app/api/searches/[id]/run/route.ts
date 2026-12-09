/**
 * POST /api/searches/{id}/run: runs the caller's pending search (#23).
 * Answers 202 at once; the search runs after the response, within Vercel's
 * 300 s (#23 Decisions: "Use Vercel's 300 s"). The caller reads the outcome
 * from `searches.status`.
 */
import { after, NextResponse } from "next/server";
import { createAsioSearch } from "@/lib/asio";
import { serviceClient, solverFromEnv, solverUntil } from "@/lib/search/config";
import { runSearch } from "@/lib/search/run";
import { supabaseSafeUntil } from "@/lib/semester/supabase-setting";
import { nextWarnFrom } from "@/lib/semester/warn-from";
import { startRun } from "@/lib/search/start";
import { createSupabaseSearchStore, loadPendingSearch } from "@/lib/search/store";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 300;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const { id } = await params;
  const client = await createClient();

  const answer = await startRun(id, {
    userId: async () => (await client.auth.getClaims()).data?.claims?.sub ?? null,
    loadPending: (searchId) => loadPendingSearch(client, searchId),
    store: () => createSupabaseSearchStore(serviceClient()),
  });

  if (answer.status === 202 && answer.run) {
    const { loaded, store } = answer.run;
    // The same date the form shows (#20), with the admin's stored date (#82).
    const nextSemesterStart = await nextWarnFrom(supabaseSafeUntil(client), new Date(startedAt).toISOString().slice(0, 19) + "Z");
    after(() =>
      runSearch(loaded, {
        // The deadlines count from the request's start ("Tighten + stuck rule").
        asio: createAsioSearch(startedAt),
        // Built when first needed, so a missing setting fails the search with its message.
        // Limited to the time left before SOLVE_END_MS, so a solve never passes maxDuration.
        solver: solverUntil(startedAt, (timeoutMs) => solverFromEnv(process.env, timeoutMs)),
        store,
        nextSemesterStart,
      }),
    );
  }
  return NextResponse.json(answer.body, { status: answer.status });
}
