/**
 * Runs one claimed search to its end (#23 slice 2): the search core, then the
 * result, or the user's message on any failure. It never throws, so the
 * search never stays "running" because of an error here.
 */
import type { AsioPort } from "@/lib/asio/types";
import type { Solver } from "@/lib/matching/solver";
import type { UtcInstant } from "@/lib/matching/types";
import { errorMessage } from "./messages";
import { search } from "./search";
import { toStoredResult, type LoadedSearch } from "./stored";
import type { SearchStore } from "./store";

export type RunPorts = {
  asio: AsioPort;
  solver: Solver;
  store: SearchStore;
  /** From when requested times get the next-semester warning (UTC, `src/lib/semester/`, #20). */
  nextSemesterStart: UtcInstant;
  /** Where the details of a failure go; never the user. */
  log?: (message: string, error: unknown) => void;
  /** The clock for the result's check time (#96); `Date.now` unless a test sets it. */
  now?: () => number;
};

export async function runSearch(loaded: LoadedSearch, ports: RunPorts): Promise<"done" | "failed"> {
  const { store, log = (message, error) => console.error(message, error) } = ports;
  try {
    const outcome = await search(loaded.request, ports);
    await store.finish(loaded.id, toStoredResult(loaded, outcome.result, ports.nextSemesterStart, outcome.checkedAt));
    return "done";
  } catch (error) {
    log(`Search ${loaded.id} failed`, error);
    try {
      await store.fail(loaded.id, errorMessage(error));
    } catch (writeError) {
      // The stuck rule shows the search as failed after 300 s (#23 Decisions).
      log(`Search ${loaded.id}: could not save the failure`, writeError);
    }
    return "failed";
  }
}
