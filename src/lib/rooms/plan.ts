/**
 * What a room-list sync changes in `rooms` (#54). Pure: no ASIO, no database.
 */
import type { AsioRoom } from "@/lib/asio/types";
import type { Complexity } from "@/lib/matching/types";
import { DEFAULT_CLASS_RULES, ruleFor, type ClassRule } from "./classes";

/** The synced part of a `rooms` row (#53); curated fields are never read or written here. */
export type SyncedRoom = {
  code: string;
  /** ASIO's room id, or null for a room the sync does not manage (seed `DEMO-` or hand-added). */
  asioId: string | null;
  capacity: number | null;
  restricted: boolean;
  active: boolean;
  /** ASIO's room class (#68), or null when unknown. */
  asioClass: string | null;
};

export type RoomSyncPlan = {
  /** Rows to insert or update by code, active, with their ASIO id (a row without one is adopted). */
  upserts: {
    code: string;
    asioId: string;
    capacity: number | null;
    /** The room's own "*" or its class's (#68 Decisions: "Yes, class rule + admin override"). */
    restricted: boolean;
    asioClass: string | null;
    /** The class's complexity; absent: not written (#68 Decisions: "Class default, per-room override wins"). */
    complexity?: Complexity;
  }[];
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
  counts: { added: number; updated: number; renamed: number; deactivated: number; leftOut: number };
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

/**
 * `rules`: what each ASIO room class sets (#68, editable by admins, #74); a class that is not synced
 * (by default VÄLIS: "Do not sync them") leaves its places out, so rows synced before turn inactive
 * like any unlisted room. PLACEHOLDER(#69): once the read-time view filters by the rule, `active`
 * should mean only "ASIO lists it", so that turning a class back on takes effect at once.
 */
export function planRoomSync(current: SyncedRoom[], listed: AsioRoom[], rules: Record<string, ClassRule> = DEFAULT_CLASS_RULES): RoomSyncPlan {
  const previousClass = new Map(current.map((room) => [room.code, room.asioClass]));
  const classOf = (room: AsioRoom) => (room.asioClass !== undefined ? room.asioClass : (previousClass.get(room.code) ?? null));
  const asio = listed.filter((room) => ruleFor(rules, classOf(room)).synced);
  const activeCodes = new Set(current.filter((room) => room.asioId !== null && room.active).map((room) => room.code));
  // The check is about ASIO's list, not the rules: a class an admin just stopped syncing still
  // counts while its rooms are active (#74 "Editable for all"); never-synced places do not.
  const counted = listed.filter((room) => ruleFor(rules, classOf(room)).synced || activeCodes.has(room.code)).length;
  if (counted < MIN_LIST_SHARE * activeCodes.size) {
    throw new RoomSyncError(
      "list_too_short",
      `ASIO listed ${counted} rooms, fewer than half of the ${activeCodes.size} active ones; nothing was changed`,
    );
  }

  const byCode = new Map(current.map((room) => [room.code, room]));
  const listedCode = new Map(asio.map((room) => [room.code, room.id]));
  const listedIds = new Set(asio.map((room) => room.id));
  const codeOfId = new Map(asio.map((room) => [room.id, room.code]));
  const counts = { added: 0, updated: 0, renamed: 0, deactivated: 0, leftOut: listed.length - asio.length };

  const upserts = asio.map((room) => {
    const existing = byCode.get(room.code);
    if (!existing) counts.added++;
    else counts.updated++;
    const asioClass = classOf(room);
    const rule = ruleFor(rules, asioClass);
    return {
      code: room.code,
      asioId: room.id,
      capacity: room.capacity,
      restricted: room.restricted || rule.restricted,
      asioClass,
      ...(rule.complexity ? { complexity: rule.complexity } : {}),
    };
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
