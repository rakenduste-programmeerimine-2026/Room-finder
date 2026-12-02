import { describe, expect, it } from "vitest";
import {
  handleClassRules,
  handleDecideEventType,
  handleEventTypeQueue,
  handleListRooms,
  handleSaveClassRule,
  handleSetRoomCapacity,
  handleSetRoomOverrides,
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

  it("stays closed while the admin tables do not exist (#72, #69, #87)", async () => {
    const store = () => {
      throw new NotConfiguredError("not yet");
    };
    const admin = createAdminAdapter(async () => actions({ userId: async () => "admin-1", store }));
    expect(await admin.access()).toEqual({ open: false, reason: "Administraatori tööriistad ei ole veel seadistatud." });
  });

  it("cannot read or change the warning date yet (PLACEHOLDER(#74, #82))", async () => {
    const admin = createAdminAdapter(async () => actions({ userId: async () => "admin-1", store: () => createMemoryAdminStore() }));
    await expect(admin.warnFrom()).rejects.toThrow("Hoiatuse kuupäeva ei saa veel muuta.");
    await expect(admin.setWarnFrom(null)).rejects.toThrow("Hoiatuse kuupäeva ei saa veel muuta.");
  });
});
