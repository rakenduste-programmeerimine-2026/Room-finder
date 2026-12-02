/** A room catalogue in memory: the stand-in until #53 and #57 exist, and the contract's reference. */
import type { SyncedRoom } from "./plan";
import type { RoomCatalogueStore } from "./sync";

export function createMemoryRoomStore(rooms: SyncedRoom[] = []): RoomCatalogueStore & { rows(): SyncedRoom[] } {
  const byCode = new Map(rooms.map((room) => [room.code, { ...room }]));
  let lastSyncedAt: string | null = null;
  let lastAttemptAt: string | null = null;
  return {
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
        byCode.set(u.code, { code: u.code, asioId: u.asioId, capacity: u.capacity, restricted: u.restricted, active: true });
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
