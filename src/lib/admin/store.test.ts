// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adminStoreContract } from "./store.contract";
import { createMemoryAdminStore, eventTypeKey } from "./store";

adminStoreContract(async (seed) => createMemoryAdminStore(seed));

describe("eventTypeKey", () => {
  it.each([
    ["Töötuba", "töötuba"],
    ["  ÕPITUBA ", "õpituba"],
    ["Mälu Mäng", "mälu mäng"],
  ])("keys %j as %j", (input, key) => {
    expect(eventTypeKey(input)).toBe(key);
  });
});

describe("createMemoryAdminStore", () => {
  it("keeps the capacity and the decision it was given", async () => {
    const store = createMemoryAdminStore({ rooms: ["DEMO-1"], uses: [{ eventType: "Töötuba", owner: "u1" }, { eventType: "Töötuba", owner: "u2" }] });
    await store.setRoomCapacity("DEMO-1", 40);
    await store.decideEventType("töötuba", "approved");
    expect(store.capacityOf("DEMO-1")).toBe(40);
    expect(store.decisionOf("TÖÖTUBA")).toBe("approved");
  });

  it("breaks a tie between spellings alphabetically, so the shown spelling is stable", async () => {
    const store = createMemoryAdminStore({ uses: [{ eventType: "töötuba", owner: "u1" }, { eventType: "Töötuba", owner: "u2" }] });
    expect(await store.eventTypeQueue()).toEqual([{ eventType: ["töötuba", "Töötuba"].sort((a, b) => a.localeCompare(b))[0], users: 2 }]);
  });
});
