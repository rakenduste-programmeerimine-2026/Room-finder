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

    const classRules = {
      ARV: { complexity: "institute_permission", restricted: true, synced: true },
      AUD10: { complexity: null, restricted: false, synced: true },
      VÄLIS: { complexity: null, restricted: true, synced: false },
    } as const;
    const rooms = [
      { code: "A-1", asioClass: "ARV", capacity: 20, handComplexity: "google_form" },
      { code: "A-2", asioClass: "AUD10", capacity: null, ownRestricted: true, handComplexity: "google_form" },
      { code: "V-1", asioClass: "VÄLIS", capacity: 40 },
    ] as const;
    const roomsSeed = { classRules: { ...classRules }, rooms: rooms.map((r) => ({ ...r })) };
    const byCode = async (store: AdminStore) => Object.fromEntries((await store.rooms()).map((r) => [r.code, r]));

    it("lists rooms with their effective values, by code", async () => {
      const store = await make(roomsSeed);
      expect(await store.rooms()).toEqual([
        { code: "A-1", asioClass: "ARV", capacity: 20, capacityOverride: null, complexity: "institute_permission", complexityOverride: null, restricted: true, ownRestricted: false, restrictedOverride: null, active: true },
        { code: "A-2", asioClass: "AUD10", capacity: null, capacityOverride: null, complexity: "google_form", complexityOverride: null, restricted: true, ownRestricted: true, restrictedOverride: null, active: true },
        { code: "V-1", asioClass: "VÄLIS", capacity: 40, capacityOverride: null, complexity: "other", complexityOverride: null, restricted: true, ownRestricted: false, restrictedOverride: null, active: false },
      ]);
    });

    it("shows an admin's capacity over ASIO's, and ASIO's again once cleared", async () => {
      const store = await make(roomsSeed);
      await store.setRoomCapacity("A-2", 18);
      expect((await byCode(store))["A-2"]).toMatchObject({ capacity: 18, capacityOverride: 18 });
      await store.setRoomCapacity("A-2", null);
      expect((await byCode(store))["A-2"]).toMatchObject({ capacity: null, capacityOverride: null });
    });

    it("reads and saves class rules; the class's rooms follow at once", async () => {
      const store = await make(roomsSeed);
      expect(await store.classRules()).toEqual(classRules);
      expect(await store.saveClassRule("ARV", { complexity: "contact_owner", restricted: false, synced: true })).toBe(true);
      expect(await store.saveClassRule("VÄLIS", { complexity: null, restricted: true, synced: true })).toBe(true);
      const after = await byCode(store);
      expect(after["A-1"]).toMatchObject({ complexity: "contact_owner", restricted: false });
      expect(after["V-1"]).toMatchObject({ active: true });
      expect((await store.classRules()).ARV).toEqual({ complexity: "contact_owner", restricted: false, synced: true });
    });

    it("refuses a rule for a class ASIO does not list", async () => {
      const store = await make(roomsSeed);
      expect(await store.saveClassRule("NEW", { complexity: null, restricted: false, synced: true })).toBe(false);
      expect(Object.keys(await store.classRules()).sort()).toEqual(["ARV", "AUD10", "VÄLIS"]);
    });

    it("lets overrides beat the class rule but never lift ASIO's own *, and clears them back", async () => {
      const store = await make(roomsSeed);
      expect(await store.setRoomOverrides("A-1", { complexity: "other", restricted: false })).toBe(true);
      expect(await store.setRoomOverrides("A-2", { complexity: null, restricted: false })).toBe(true);
      let now = await byCode(store);
      expect(now["A-1"]).toMatchObject({ complexity: "other", complexityOverride: "other", restricted: false, restrictedOverride: false });
      expect(now["A-2"]).toMatchObject({ restricted: true, restrictedOverride: false });
      await store.setRoomOverrides("A-1", { complexity: null, restricted: null });
      now = await byCode(store);
      expect(now["A-1"]).toMatchObject({ complexity: "institute_permission", complexityOverride: null, restricted: true, restrictedOverride: null });
      expect(await store.setRoomOverrides("NOPE-1", { complexity: null, restricted: null })).toBe(false);
    });

    it("stores and clears the next-semester warning date (#82)", async () => {
      const store = await make({});
      expect(await store.semesterSafeUntil()).toBeNull();
      await store.setSemesterSafeUntil("2027-01-04T22:00:00Z");
      expect(await store.semesterSafeUntil()).toBe("2027-01-04T22:00:00Z");
      await store.setSemesterSafeUntil(null);
      expect(await store.semesterSafeUntil()).toBeNull();
    });

    it("refuses to decide a type that is not in the queue", async () => {
      const store = await make({ seeded: ["Seminar"], uses: uses("Mälumäng", "u1") });
      expect(await store.decideEventType("Mälumäng", "approved")).toBe(false);
      expect(await store.decideEventType("Seminar", "rejected")).toBe(false);
      expect(await store.decideEventType("Unknown", "approved")).toBe(false);
    });
  });
}
