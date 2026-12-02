/**
 * Everything the run route decides before it answers (#23 slice 2). All
 * session-bound work happens here, before the response, because cookies
 * cannot be refreshed after it; the search itself runs afterwards.
 */
import { errorMessage } from "./messages";
import { toRequest, type LoadedSearch } from "./stored";
import type { PendingSearch, SearchStore } from "./store";

export type StartDeps = {
  /** The caller's user id, from their session; null without one. */
  userId: () => Promise<string | null>;
  /** The caller's own pending search, read with their session (row level security). */
  loadPending: (id: string) => Promise<PendingSearch | null | "not_pending">;
  /** The store with the server key; throws when it is not configured (#57). */
  store: () => SearchStore;
};

export type StartAnswer =
  | { status: 202; body: { id: string }; run?: { loaded: LoadedSearch; store: SearchStore } }
  | { status: 400 | 401 | 404 | 409 | 503; body: { error: string } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function startRun(id: string, deps: StartDeps): Promise<StartAnswer> {
  if (!UUID.test(id)) return { status: 400, body: { error: "Vigane otsingu tunnus." } };
  if ((await deps.userId()) === null) return { status: 401, body: { error: "Seanss puudub. Laadi leht uuesti." } };

  const pending = await deps.loadPending(id);
  if (pending === null) return { status: 404, body: { error: "Sellist otsingut ei ole." } };
  if (pending === "not_pending") return { status: 409, body: { error: "See otsing on juba käivitatud." } };

  let store: SearchStore;
  try {
    store = deps.store();
  } catch (error) {
    return { status: 503, body: { error: errorMessage(error) } };
  }
  // Atomic: of two requests for the same search, one runs it (#23 Unconfirmed decisions).
  if (!(await store.claim(id))) return { status: 409, body: { error: "See otsing on juba käivitatud." } };

  try {
    return { status: 202, body: { id }, run: { loaded: toRequest(pending.row, pending.rooms), store } };
  } catch (error) {
    // Bad input fails the search at once; the caller reads the message from its status.
    // If even that write fails, the stuck rule ends the search after 300 s.
    await store.fail(id, errorMessage(error)).catch((writeError: unknown) => console.error(`Search ${id}: could not save the failure`, writeError));
    return { status: 202, body: { id } };
  }
}
