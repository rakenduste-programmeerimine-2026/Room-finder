"use server";
/**
 * The UI's room-list refresh (#54, used by #55): at most once per 24 hours for
 * everyone together. Returns when the list was last synced, in UTC. A refresh
 * that ran also renews the curriculum catalogue (#48).
 */
import { refreshCatalogue } from "@/lib/asio/catalogue-server";
import { createClient } from "@/lib/supabase/server";
import { handleRefresh, roomStore, type RefreshResult } from "./server";

export async function refreshRoomList(): Promise<RefreshResult> {
  const client = await createClient();
  return handleRefresh({
    userId: async () => (await client.auth.getClaims()).data?.claims?.sub ?? null,
    store: roomStore,
    onRefreshed: refreshCatalogue,
  });
}
