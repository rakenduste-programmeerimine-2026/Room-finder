/**
 * The real `CsvFiles` adapter (#31): sends the chosen file to POST /api/csv/check,
 * which decodes and checks it on the server. Written by the backend role with
 * the user's permission (#31 Decisions: "Yes, stack on #40 (Recommended)").
 *
 * The route needs the browser's anonymous session, so the adapter makes sure
 * it exists first (#40 Decisions: "Cookie session on page load").
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous-session";
import type { CsvCheck, CsvFiles } from "./ports";

export const CSV_CHECK_URL = "/api/csv/check";

/** `client` is called when first needed, so no browser client is made during server rendering. */
export function createCsvFilesAdapter(
  client: () => Pick<SupabaseClient, "auth">,
  send: typeof fetch = (...args) => fetch(...args),
): CsvFiles {
  return {
    async check(file) {
      await ensureAnonymousSession(client());
      const body = new FormData();
      body.append("file", file, file.name);
      const response = await send(CSV_CHECK_URL, { method: "POST", body });
      const answer: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const error = (answer as { error?: unknown } | null)?.error;
        throw new Error(typeof error === "string" ? error : "CSV-faili kontrollimine ebaõnnestus.");
      }
      // The route answers with `parseTimeWindowsCsv`, whose periods all have source "csv".
      return answer as CsvCheck;
    },
  };
}
