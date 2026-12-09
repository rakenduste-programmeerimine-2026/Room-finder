/**
 * GET /api/rooms/sync (#94): when the room list was last synced and from when the next refresh
 * is allowed, for the UI's `RoomSync.state()` (#55), without starting a sync. The same for
 * everyone and not personal, so it needs no session. Not kept in any cache, because anyone's
 * refresh changes it and an old answer would turn the refresh button on again.
 */
import { connection } from "next/server";
import { handleSyncState } from "@/lib/rooms/server";

export async function GET(): Promise<Response> {
  await connection(); // per request: the answer depends on the current time
  const result = await handleSyncState();
  const headers = { "Cache-Control": "no-store" };
  return result.ok
    ? Response.json({ state: result.state }, { headers })
    : Response.json({ error: result.error }, { status: 500, headers });
}
