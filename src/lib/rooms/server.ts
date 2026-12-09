/**
 * The room sync's server-side wiring (#54). Server code only.
 */
import { createPageFetcher, roomListUrl } from "@/lib/asio/http";
import { parseRoomList } from "@/lib/asio/parse";
import type { AsioRoom } from "@/lib/asio/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { readRoomClasses, RoomClassError } from "./classes";
import { RoomSyncError } from "./plan";
import { createSupabaseRoomStore } from "./supabase-store";
import {
  readSyncState,
  refreshRooms,
  syncIfDue,
  toUtcInstant,
  type RefreshAnswer,
  type RoomCatalogueStore,
  type SyncDeps,
  type SyncState,
} from "./sync";

/**
 * ASIO's room list, read fresh: never from the shared cache, so a refresh is never hours old.
 * Each room gets its ASIO class from the class pages (#68): null when the pages list it under
 * none, absent when not every page could be read, so it keeps its previous class.
 */
export async function fetchRoomListFresh(
  fetchPage: (url: string) => Promise<string> = createPageFetcher(),
  /** The classes that are not synced: their pages are required (#74 "Editable for all"). */
  unsynced?: string[],
): Promise<AsioRoom[]> {
  const html = await fetchPage(roomListUrl());
  const rooms = parseRoomList(html);
  const { classOf, complete } = await readRoomClasses(fetchPage, html, unsynced === undefined ? {} : { required: unsynced });
  return rooms.map((room) => {
    const asioClass = classOf.get(room.id);
    if (asioClass !== undefined) return { ...room, asioClass };
    return complete ? { ...room, asioClass: null } : room;
  });
}

/** The production list reader, with the unsynced classes' pages required. */
const freshList = (unsynced: string[]) => fetchRoomListFresh(undefined, unsynced);

export class NotConfiguredError extends Error {}

/**
 * The Supabase store on #53's columns, with #57's server client. Without
 * `SUPABASE_SECRET_KEY` in the server environment the sync is not configured.
 */
export function roomStore(): RoomCatalogueStore {
  try {
    return createSupabaseRoomStore(createAdminClient());
  } catch (error) {
    throw new NotConfiguredError(error instanceof Error ? error.message : String(error));
  }
}

const now = () => toUtcInstant(Date.now());

export type RefreshResult = ({ ok: true } & RefreshAnswer) | { ok: false; error: string };

/**
 * The refresh's logic, apart from Next.js: the user's message in Estonian, details only in the log.
 * `onRefreshed` runs only after a sync that passed the 24 h gate and succeeded (the curriculum
 * catalogue's refresh, #48); its errors are logged and never change the answer.
 */
export async function handleRefresh(deps: {
  userId: () => Promise<string | null>;
  store: () => RoomCatalogueStore;
  fetchRoomList?: (unsynced: string[]) => Promise<AsioRoom[]>;
  now?: () => string;
  onRefreshed?: () => void;
}): Promise<RefreshResult> {
  const result = await refreshOnce(deps);
  if (result.ok && result.refreshed && deps.onRefreshed) {
    try {
      deps.onRefreshed();
    } catch (error) {
      console.error("Refresh side effect failed", error);
    }
  }
  return result;
}

async function refreshOnce(deps: Parameters<typeof handleRefresh>[0]): Promise<RefreshResult> {
  if ((await deps.userId()) === null) return { ok: false, error: "Seanss puudub. Laadi leht uuesti." };
  let store: RoomCatalogueStore;
  try {
    store = deps.store();
  } catch {
    return { ok: false, error: "Ruumide nimekirja uuendamine ei ole veel seadistatud." };
  }
  try {
    const sync: SyncDeps = { store, fetchRoomList: deps.fetchRoomList ?? freshList, now: deps.now ?? now };
    return { ok: true, ...(await refreshRooms(sync)) };
  } catch (error) {
    console.error("Room list refresh failed", error);
    if (error instanceof RoomSyncError || error instanceof RoomClassError) {
      return { ok: false, error: "ASIO ruumide nimekiri tundub poolik, seega jäeti see kasutamata. Proovi homme uuesti." };
    }
    return { ok: false, error: "Ruumide nimekirja uuendamine ebaõnnestus. Proovi homme uuesti." };
  }
}

export type SyncStateResult = { ok: true; state: SyncState | null } | { ok: false; error: string };

/**
 * The sync state for GET /api/rooms/sync (#94): the same for everyone and not personal, so no
 * session. The state is null while the sync is not configured (no secret key), which the UI shows
 * as not known; a failed read gives the user's message in Estonian, details only in the log.
 */
export async function handleSyncState(
  deps: { store: () => RoomCatalogueStore; now?: () => string } = { store: roomStore },
): Promise<SyncStateResult> {
  let store: RoomCatalogueStore;
  try {
    store = deps.store();
  } catch (error) {
    if (error instanceof NotConfiguredError) return { ok: true, state: null };
    throw error;
  }
  try {
    return { ok: true, state: await readSyncState(store, (deps.now ?? now)()) };
  } catch (error) {
    console.error("Room sync state read failed", error);
    return { ok: false, error: "Ruumide nimekirja uuendamise aega ei õnnestunud lugeda." };
  }
}

/**
 * PLACEHOLDER(#40): #40's room-list read calls this; until then the lazy sync never runs.
 * For the room-list read (#40): syncs in the background when due. `schedule` is
 * Next.js `after()`, so the read never waits for ASIO. Never throws.
 */
export function syncRoomsIfDueAfter(schedule: (task: () => Promise<void>) => void, store?: () => RoomCatalogueStore): void {
  schedule(async () => {
    try {
      await syncIfDue({ store: (store ?? roomStore)(), fetchRoomList: freshList, now });
    } catch (error) {
      if (!(error instanceof NotConfiguredError)) console.error("Lazy room sync failed", error);
    }
  });
}
