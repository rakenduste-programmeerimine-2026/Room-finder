/** A room catalogue in memory: the stand-in until #53 and #57 exist, and the contract's reference. */
import type { Complexity } from "@/lib/matching/types";
import { DEFAULT_CLASS_RULES, type ClassRule } from "./classes";
import type { SyncedRoom } from "./plan";
import type { RoomCatalogueStore } from "./sync";

export function createMemoryRoomStore(
  rooms: SyncedRoom[] = [],
  rules: Record<string, ClassRule> = DEFAULT_CLASS_RULES,
): RoomCatalogueStore & { rows(): SyncedRoom[]; complexityOf(code: string): Complexity | undefined } {
  const byCode = new Map(rooms.map((room) => [room.code, { ...room }]));
  /** The curated column the sync may now set from the room's class (#68); absent: never set. */
  const complexity = new Map<string, Complexity>();
  let lastSyncedAt: string | null = null;
  let lastAttemptAt: string | null = null;
  return {
    complexityOf: (code) => complexity.get(code),
    classRules: async () => ({ ...rules }),
    rows: () => [...byCode.values()].map((room) => ({ ...room })).sort((a, b) => a.code.localeCompare(b.code)),
    syncedRooms: async () => [...byCode.values()].map((room) => ({ ...room })),
    async apply(plan, syncedAt) {
      for (const code of plan.release) byCode.set(code, { ...byCode.get(code)!, asioId: null });
      for (const { code, clearAsioId } of plan.deactivate) {
        const room = byCode.get(code)!;
        byCode.set(code, { ...room, active: false, asioId: clearAsioId ? null : room.asioId });
      }
      for (const u of plan.upserts) {
        if ([...byCode.values()].some((r) => r.asioId === u.asioId && r.code !== u.code)) {
          throw new Error(`ASIO id ${u.asioId} is already held by another room`);
        }
        byCode.set(u.code, { code: u.code, asioId: u.asioId, capacity: u.capacity, restricted: u.restricted, active: true, asioClass: u.asioClass });
        if (u.complexity) complexity.set(u.code, u.complexity);
      }
      lastSyncedAt = syncedAt;
    },
    state: async () => ({ lastSyncedAt, lastAttemptAt }),
    async claimAttempt(now, minGapMs) {
      if (lastAttemptAt !== null && Date.parse(now) - Date.parse(lastAttemptAt) < minGapMs) return false;
      lastAttemptAt = now;
      return true;
    },
  };
}
