/**
 * The real `RoomSync` adapter (#55): the backend's Server Action `refreshRoomList()` (#54). It is
 * imported only when a refresh is asked for, so the component tests, which load this file through
 * `backend.tsx`, never load the server modules behind it ("server-only" throws there).
 */
import type { RefreshResult } from "@/lib/rooms/server";
import type { RoomSync } from "./ports";

type Refresh = () => Promise<RefreshResult>;

const refreshRoomList: Refresh = async () => (await import("@/lib/rooms/actions")).refreshRoomList();

export function createRoomSyncAdapter(refresh: Refresh = refreshRoomList): RoomSync {
  return {
    // PLACEHOLDER(#94): the browser cannot read the sync state yet, so it is not known until a refresh answers.
    state: async () => null,
    async refresh() {
      const answer = await refresh();
      if (!answer.ok) throw new Error(answer.error);
      const { refreshed, lastSyncedAt, nextRefreshAt } = answer;
      return { refreshed, lastSyncedAt, nextRefreshAt };
    },
  };
}
