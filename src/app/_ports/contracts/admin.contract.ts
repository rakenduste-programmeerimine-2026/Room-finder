import { describe, expect, it } from "vitest";
import { ROOM_CAPACITY } from "@/app/_lib/admin";
import type { Admin } from "../admin";
import { COMPLEXITIES } from "../ports";

/**
 * What the admin panel relies on from any Admin adapter (#73). The stub runs it in admin-stub.test.ts;
 * the real adapter must pass it against a database with rooms, classes and a queued event type (#74).
 */
export function adminContract(make: () => Admin): void {
  describe("Admin contract", () => {
    it("says whether this browser may use the panel", async () => {
      expect(["admin", "no_access", "unavailable"]).toContain(await make().access());
    });

    it("lists rooms by code, with values in range, and ASIO's own * always restricted", async () => {
      const rooms = await make().rooms();
      expect(rooms.length).toBeGreaterThan(0);
      expect(rooms.map((r) => r.code)).toEqual(rooms.map((r) => r.code).sort());
      for (const room of rooms) {
        for (const capacity of [room.capacity, room.capacityOverride]) {
          expect(capacity === null || (Number.isInteger(capacity) && capacity >= ROOM_CAPACITY.min && capacity <= ROOM_CAPACITY.max)).toBe(true);
        }
        expect(COMPLEXITIES).toContain(room.complexity);
        if (room.ownRestricted) expect(room.restricted).toBe(true);
      }
    });

    it.each([ROOM_CAPACITY.min, ROOM_CAPACITY.max])("keeps a capacity of %i, and clears it with null", async (capacity) => {
      const admin = make();
      const [room] = await admin.rooms();
      await admin.setRoomCapacity(room.code, capacity);
      expect((await admin.rooms())[0]).toMatchObject({ capacity, capacityOverride: capacity });
      await admin.setRoomCapacity(room.code, null);
      expect((await admin.rooms())[0].capacityOverride).toBeNull();
    });

    it.each([ROOM_CAPACITY.min - 1, ROOM_CAPACITY.max + 1, 1.5])("refuses a capacity of %d", async (capacity) => {
      const admin = make();
      const [room] = await admin.rooms();
      await expect(admin.setRoomCapacity(room.code, capacity)).rejects.toThrow(Error);
    });

    it("refuses a room that does not exist", async () => {
      await expect(make().setRoomCapacity("EI-OLE-1", 10)).rejects.toThrow(Error);
    });

    it("keeps a room's overrides and applies them, but ASIO's own * stays", async () => {
      const admin = make();
      for (const room of await admin.rooms()) {
        await admin.setRoomOverrides(room.code, { complexity: "other", restricted: false });
      }
      for (const room of await admin.rooms()) {
        expect(room).toMatchObject({ complexity: "other", complexityOverride: "other", restrictedOverride: false });
        expect(room.restricted).toBe(room.ownRestricted);
      }
    });

    it("keeps a class rule, and refuses a class ASIO does not list", async () => {
      const admin = make();
      const [asioClass] = Object.keys(await admin.classRules());
      const rule = { complexity: "google_form" as const, restricted: true, synced: false };
      await admin.saveClassRule(asioClass, rule);
      expect((await admin.classRules())[asioClass]).toEqual(rule);
      await expect(admin.saveClassRule("EI-OLE", rule)).rejects.toThrow(Error);
    });

    it("lists the queue most users first; a decided type leaves it and cannot be decided again", async () => {
      const admin = make();
      const queue = await admin.eventTypeQueue();
      expect(queue.map((q) => q.users)).toEqual(queue.map((q) => q.users).sort((a, b) => b - a));
      for (const q of queue) expect(q.users).toBeGreaterThanOrEqual(2);
      const [first] = queue;
      await admin.decideEventType(first.eventType, "rejected");
      expect((await admin.eventTypeQueue()).map((q) => q.eventType)).not.toContain(first.eventType);
      await expect(admin.decideEventType(first.eventType, "approved")).rejects.toThrow(Error);
    });

    it("keeps the warning date, and clears it with null", async () => {
      const admin = make();
      await admin.setWarnFrom("2027-01-14T22:00:00Z");
      expect(await admin.warnFrom()).toBe("2027-01-14T22:00:00Z");
      await admin.setWarnFrom(null);
      expect(await admin.warnFrom()).toBeNull();
    });
  });
}
