/**
 * The real `RoomSync` adapter (#55). `state()` reads GET /api/rooms/sync (#94), which is not
 * personal and needs no session; written by the backend role with the user's permission (#94
 * Decisions). `refresh()` is the backend's Server Action `refreshRoomList()` (#54), imported only
 * when a refresh is asked for, so the component tests, which load this file through
 * `backend.tsx`, never load the server modules behind it ("server-only" throws there).
 */
import type { RefreshResult } from "@/lib/rooms/server";
import type { RoomSync, RoomSyncState } from "./ports";

type Refresh = () => Promise<RefreshResult>;

const refreshRoomList: Refresh = async () => (await import("@/lib/rooms/actions")).refreshRoomList();

export function createRoomSyncAdapter(
  refresh: Refresh = refreshRoomList,
  send: typeof fetch = (...args) => fetch(...args),
): RoomSync {
  return {
    async state() {
      const response = await send("/api/rooms/sync");
      const body = (await response.json().catch(() => null)) as { state?: RoomSyncState | null; error?: unknown } | null;
      if (!response.ok || body?.state === undefined) {
        throw new Error(typeof body?.error === "string" ? body.error : "Ruumide nimekirja uuendamise aega ei õnnestunud laadida.");
      }
      // Null while the backend's sync is not configured, so not known.
      return body.state;
    },
    async refresh() {
      const answer = await refresh();
      if (!answer.ok) throw new Error(answer.error);
      const { refreshed, lastSyncedAt, nextRefreshAt } = answer;
      return { refreshed, lastSyncedAt, nextRefreshAt };
    },
  };
}
