import { describe, expect, it } from "vitest";
import type { SyncedRoom } from "./plan";
import type { RoomCatalogueStore } from "./sync";

/**
 * What the sync relies on from any RoomCatalogueStore (#54). The Supabase
 * adapter runs it against local Supabase once #53's columns exist.
 */
export function roomStoreContract(make: (rooms: SyncedRoom[]) => Promise<RoomCatalogueStore>): void {
  const room = (code: string, asioId: string | null, active = true): SyncedRoom => ({ code, asioId, capacity: 30, restricted: false, active, asioClass: null });

  describe("RoomCatalogueStore contract", () => {
    it("applies deactivations before upserts, so a renamed room's id can move", async () => {
      const store = await make([room("DEMO-1", "1")]);
      await store.apply(
        {
          release: [],
          deactivate: [{ code: "DEMO-1", clearAsioId: true }],
          upserts: [{ code: "DEMO-1A", asioId: "1", capacity: null, restricted: true, asioRestricted: true, asioClass: null }],
          counts: { added: 1, updated: 0, renamed: 1, deactivated: 1, leftOut: 0 },
        },
        "2026-11-29T10:00:00Z",
      );
      const rows = (await store.syncedRooms()).sort((a, b) => a.code.localeCompare(b.code));
      expect(rows).toEqual([
        { code: "DEMO-1", asioId: null, capacity: 30, restricted: false, active: false, asioClass: null },
        { code: "DEMO-1A", asioId: "1", capacity: null, restricted: true, active: true, asioClass: null },
      ]);
      expect((await store.state()).lastSyncedAt).toBe("2026-11-29T10:00:00Z");
    });

    it("keeps an inactive room's id when told to, and adopts a row without one", async () => {
      const store = await make([room("DEMO-2", "2"), room("SEED-1", null)]);
      await store.apply(
        {
          release: [],
          deactivate: [{ code: "DEMO-2", clearAsioId: false }],
          upserts: [{ code: "SEED-1", asioId: "7", capacity: 12, restricted: false, asioRestricted: false, asioClass: null }],
          counts: { added: 0, updated: 1, renamed: 0, deactivated: 1, leftOut: 0 },
        },
        "2026-11-29T10:00:00Z",
      );
      const rows = (await store.syncedRooms()).sort((a, b) => a.code.localeCompare(b.code));
      expect(rows).toEqual([
        { code: "DEMO-2", asioId: "2", capacity: 30, restricted: false, active: false, asioClass: null },
        { code: "SEED-1", asioId: "7", capacity: 12, restricted: false, active: true, asioClass: null },
      ]);
    });

    it("claims an attempt at most once per gap, for everyone together", async () => {
      const store = await make([]);
      const gap = 24 * 3_600_000;
      expect(await store.claimAttempt("2026-11-29T10:00:00Z", gap)).toBe(true);
      expect(await store.claimAttempt("2026-11-30T09:59:59Z", gap)).toBe(false);
      expect(await store.claimAttempt("2026-11-30T10:00:00Z", gap)).toBe(true);
      expect((await store.state()).lastAttemptAt).toBe("2026-11-30T10:00:00Z");
    });

    it("swaps ids between two listed rooms when told to release them first", async () => {
      const store = await make([room("DEMO-X", "1"), room("DEMO-Y", "2")]);
      await store.apply(
        {
          release: ["DEMO-X", "DEMO-Y"],
          deactivate: [],
          upserts: [
            { code: "DEMO-X", asioId: "2", capacity: 30, restricted: false, asioRestricted: false, asioClass: null },
            { code: "DEMO-Y", asioId: "1", capacity: 30, restricted: false, asioRestricted: false, asioClass: null },
          ],
          counts: { added: 0, updated: 2, renamed: 0, deactivated: 0, leftOut: 0 },
        },
        "2026-11-29T10:00:00Z",
      );
      const ids = (await store.syncedRooms()).map((r) => [r.code, r.asioId]).sort();
      expect(ids).toEqual([
        ["DEMO-X", "2"],
        ["DEMO-Y", "1"],
      ]);
    });

    it("lets only one of two simultaneous claims through", async () => {
      const store = await make([]);
      const gap = 24 * 3_600_000;
      const results = await Promise.all([store.claimAttempt("2026-11-29T10:00:00Z", gap), store.claimAttempt("2026-11-29T10:00:00Z", gap)]);
      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it("starts with no sync and no attempt", async () => {
      expect(await (await make([])).state()).toEqual({ lastSyncedAt: null, lastAttemptAt: null });
    });
  });
}
