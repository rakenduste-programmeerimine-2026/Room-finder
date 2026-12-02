import { describe, expect, it } from "vitest";
import type { AdminSeed, AdminStore } from "./store";

/**
 * What the admin actions (#74) rely on from any AdminStore. The Supabase adapter
 * runs it against local Supabase once #72, #69 and #87 exist; `make` seeds the
 * admins, rooms, seeded types and searches it needs.
 */
export function adminStoreContract(make: (seed: AdminSeed) => Promise<AdminStore>): void {
  const uses = (eventType: string, ...owners: string[]) => owners.map((owner) => ({ eventType, owner }));

  describe("AdminStore contract", () => {
    it("knows who is an admin", async () => {
      const store = await make({ admins: ["admin-1"] });
      expect(await store.isAdmin("admin-1")).toBe(true);
      expect(await store.isAdmin("user-1")).toBe(false);
    });

    it("sets and clears a room's capacity, and says when the room does not exist", async () => {
      const store = await make({ rooms: ["DEMO-1"] });
      expect(await store.setRoomCapacity("DEMO-1", 24)).toBe(true);
      expect(await store.setRoomCapacity("DEMO-1", null)).toBe(true);
      expect(await store.setRoomCapacity("NOPE-1", 24)).toBe(false);
    });

    it("queues a type only once at least 2 different users used it", async () => {
      const store = await make({ uses: [...uses("Mälumäng", "u1", "u1"), ...uses("Töötuba", "u1", "u2")] });
      expect(await store.eventTypeQueue()).toEqual([{ eventType: "Töötuba", users: 2 }]);
    });

    it("groups spellings case-insensitively, shows the most used one and lists most users first", async () => {
      const store = await make({
        uses: [...uses("töötuba", "u1"), ...uses("Töötuba", "u2", "u3"), ...uses("Häkaton", "u1", "u2", "u3", "u4")],
      });
      expect(await store.eventTypeQueue()).toEqual([
        { eventType: "Häkaton", users: 4 },
        { eventType: "Töötuba", users: 3 },
      ]);
    });

    it("never queues a seeded type, which is shared without approval", async () => {
      const store = await make({ seeded: ["Seminar"], uses: uses("seminar", "u1", "u2") });
      expect(await store.eventTypeQueue()).toEqual([]);
    });

    it.each(["approved", "rejected"] as const)("takes a type out of the queue once %s, matching any spelling", async (decision) => {
      const store = await make({ uses: uses("Töötuba", "u1", "u2") });
      expect(await store.decideEventType("TÖÖTUBA", decision)).toBe(true);
      expect(await store.eventTypeQueue()).toEqual([]);
      expect(await store.decideEventType("Töötuba", decision)).toBe(false);
    });

    it("refuses to decide a type that is not in the queue", async () => {
      const store = await make({ seeded: ["Seminar"], uses: uses("Mälumäng", "u1") });
      expect(await store.decideEventType("Mälumäng", "approved")).toBe(false);
      expect(await store.decideEventType("Seminar", "rejected")).toBe(false);
      expect(await store.decideEventType("Unknown", "approved")).toBe(false);
    });
  });
}
