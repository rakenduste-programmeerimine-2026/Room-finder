/**
 * What a room-list sync changes in `rooms` (#54). Pure: no ASIO, no database.
 */
import type { AsioRoom } from "@/lib/asio/types";

/** The synced part of a `rooms` row (#53); curated fields are never read or written here. */
export type SyncedRoom = {
  code: string;
  /** ASIO's room id, or null for a room the sync does not manage (seed `DEMO-` or hand-added). */
  asioId: string | null;
  capacity: number | null;
  restricted: boolean;
  active: boolean;
};

export type RoomSyncPlan = {
  /** Rows to insert or update by code, active, with their ASIO id (a row without one is adopted). */
  upserts: { code: string; asioId: string; capacity: number | null; restricted: boolean }[];
  /**
   * Rows ASIO still lists whose id ASIO now gives another code: they give the id
   * up and get their new one from the upserts. Apply these first of all.
   */
  release: string[];
  /**
   * Rows to mark inactive. `clearAsioId` when ASIO now lists that id under another
   * code (a rename), so the id can move; otherwise the id stays for a later return.
   * Apply these before the upserts, so an id is never held by two rows.
   */
  deactivate: { code: string; clearAsioId: boolean }[];
  /** For the log and the user. */
  counts: { added: number; updated: number; renamed: number; deactivated: number };
};

export class RoomSyncError extends Error {
  constructor(
    readonly code: "list_too_short",
    message: string,
  ) {
    super(message);
    this.name = "RoomSyncError";
  }
}

/** Below this share of the active synced rooms, a fetched list is not trusted (#54 Unconfirmed decisions). */
export const MIN_LIST_SHARE = 0.5;

export function planRoomSync(current: SyncedRoom[], asio: AsioRoom[]): RoomSyncPlan {
  const activeSynced = current.filter((room) => room.asioId !== null && room.active).length;
  if (asio.length < MIN_LIST_SHARE * activeSynced) {
    throw new RoomSyncError(
      "list_too_short",
      `ASIO listed ${asio.length} rooms, fewer than half of the ${activeSynced} active ones; nothing was changed`,
    );
  }

  const byCode = new Map(current.map((room) => [room.code, room]));
  const listedCode = new Map(asio.map((room) => [room.code, room.id]));
  const listedIds = new Set(asio.map((room) => room.id));
  const codeOfId = new Map(asio.map((room) => [room.id, room.code]));
  const counts = { added: 0, updated: 0, renamed: 0, deactivated: 0 };

  const upserts = asio.map((room) => {
    const existing = byCode.get(room.code);
    if (!existing) counts.added++;
    else counts.updated++;
    return { code: room.code, asioId: room.id, capacity: room.capacity, restricted: room.restricted };
  });

  // A synced row whose code ASIO no longer lists turns inactive (#54: "Keep, mark inactive";
  // a renamed room: "New room, old inactive"). Rows without an ASIO id are left alone.
  const deactivate = current
    .filter((room) => room.asioId !== null && room.active && !listedCode.has(room.code))
    .map((room) => {
      const renamed = listedIds.has(room.asioId!);
      if (renamed) counts.renamed++;
      counts.deactivated++;
      return { code: room.code, clearAsioId: renamed };
    });
  // An inactive row whose id moved to another code gives the id up too.
  for (const room of current) {
    if (room.asioId !== null && !room.active && !listedCode.has(room.code) && listedIds.has(room.asioId)) {
      deactivate.push({ code: room.code, clearAsioId: true });
    }
  }

  // A row ASIO still lists whose id ASIO now gives another code (ids swapped or reused).
  const release = current
    .filter((room) => room.asioId !== null && listedCode.has(room.code) && codeOfId.has(room.asioId) && codeOfId.get(room.asioId) !== room.code)
    .map((room) => room.code);

  return { upserts, release, deactivate, counts };
}
