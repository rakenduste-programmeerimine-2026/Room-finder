import { describe, expect, it } from "vitest";
import {
  handleClassRules,
  handleDecideEventType,
  handleEventTypeQueue,
  handleGetSemesterSafeUntil,
  handleListRooms,
  handleSaveClassRule,
  handleSetRoomCapacity,
  handleSetRoomOverrides,
  handleSetSemesterSafeUntil,
  NotConfiguredError,
  type AdminDeps,
} from "@/lib/admin/server";
import { createMemoryAdminStore } from "@/lib/admin/store";
import { createAdminAdapter, type AdminActions } from "./admin-actions";
import { adminContract } from "./contracts/admin.contract";

/** The Server Actions' own logic on an in-memory store, as `actions.ts` wires it to Supabase. */
function actions(deps: AdminDeps): AdminActions {
  return {
    listRooms: () => handleListRooms(deps),
    setRoomCapacity: (code, capacity) => handleSetRoomCapacity(deps, code, capacity),
    setRoomOverrides: (code, overrides) => handleSetRoomOverrides(deps, code, overrides),
    getRoomClassRules: () => handleClassRules(deps),
    saveRoomClassRule: (asioClass, rule) => handleSaveClassRule(deps, asioClass, rule),
    listEventTypeQueue: () => handleEventTypeQueue(deps),
    decideEventType: (eventType, decision) => handleDecideEventType(deps, eventType, decision),
    getSemesterSafeUntil: () => handleGetSemesterSafeUntil(deps),
    setSemesterSafeUntil: (at) => handleSetSemesterSafeUntil(deps, at),
  };
}

function seeded(userId: string | null = "admin-1") {
  const store = createMemoryAdminStore({
    admins: ["admin-1"],
    rooms: [
      { code: "A-002", capacity: 401, asioClass: "AUDyle100" },
      { code: "N-416", asioClass: "NOU", ownRestricted: true },
    ],
    classRules: {
      AUDyle100: { complexity: null, restricted: false, synced: true },
      NOU: { complexity: "contact_owner", restricted: true, synced: true },
    },
    uses: [
      { eventType: "õpituba", owner: "u1" },
      { eventType: "Õpituba", owner: "u2" },
    ],
  });
  let at: string | null = null;
  const date = { read: async () => at, write: async (next: string | null) => void (at = next) };
  return createAdminAdapter(async () => actions({ userId: async () => userId, store: () => store }), date);
}

adminContract(() => seeded());

describe("createAdminAdapter", () => {
  it("opens for an admin", async () => {
    expect(await seeded().access()).toEqual({ open: true });
  });

  it.each([
    ["someone", "Selleks on vaja administraatori õigusi."],
    [null, "Seanss puudub. Logi uuesti sisse."],
  ])("stays closed for user %s with the backend's reason", async (userId, reason) => {
    expect(await seeded(userId).access()).toEqual({ open: false, reason });
    await expect(seeded(userId).rooms()).rejects.toThrow(reason);
  });

  it("stays closed without Supabase settings on the server", async () => {
    const store = () => {
      throw new NotConfiguredError("not yet");
    };
    const admin = createAdminAdapter(async () => actions({ userId: async () => "admin-1", store }));
    expect(await admin.access()).toEqual({ open: false, reason: "Administraatori tööriistad ei ole veel seadistatud." });
  });

  it("reads and changes the warning date through the backend's actions (#74, #82)", async () => {
    const store = createMemoryAdminStore({ admins: ["admin-1"] });
    const deps = { userId: async () => "admin-1", store: () => store, now: () => "2026-12-09T10:00:00Z" };
    const admin = createAdminAdapter(async () => actions(deps));
    expect(await admin.warnFrom()).toBeNull();
    await admin.setWarnFrom("2027-01-04T22:00:00Z");
    expect(await admin.warnFrom()).toBe("2027-01-04T22:00:00Z");
    await expect(admin.setWarnFrom("2026-12-01T22:00:00Z")).rejects.toThrow("Hoiatuse kuupäev peab olema tulevikus");
  });

  it("does not let a non-admin read the warning date", async () => {
    const admin = createAdminAdapter(async () => actions({ userId: async () => "user-1", store: () => createMemoryAdminStore() }));
    await expect(admin.warnFrom()).rejects.toThrow("Selleks on vaja administraatori õigusi.");
  });
});
