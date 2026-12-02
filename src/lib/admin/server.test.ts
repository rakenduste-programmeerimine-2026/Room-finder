// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { ADMIN_LIMITS, handleDecideEventType, handleEventTypeQueue, handleSetRoomCapacity, NotConfiguredError, type AdminDeps } from "./server";
import { createMemoryAdminStore, type AdminStore } from "./store";

const seed = {
  admins: ["admin-1"],
  rooms: ["DEMO-1", "A".repeat(32)],
  seeded: ["Seminar"],
  uses: ["u1", "u2"].map((owner) => ({ eventType: "Töötuba", owner })),
};
const as =(userId: string | null = "admin-1") => {
  const memory = createMemoryAdminStore(seed);
  return { memory, deps: { userId: async () => userId, store: () => memory } satisfies AdminDeps };
};

describe("who may act", () => {
  const actions = [
    ["setRoomCapacity", (d: AdminDeps) => handleSetRoomCapacity(d, "DEMO-1", 30)],
    ["eventTypeQueue", (d: AdminDeps) => handleEventTypeQueue(d)],
    ["decideEventType", (d: AdminDeps) => handleDecideEventType(d, "Töötuba", "approved")],
  ] as const;

  it.each(actions)("%s needs a session", async (_name, act) => {
    expect(await act(as(null).deps)).toEqual({ ok: false, error: "Seanss puudub. Logi uuesti sisse." });
  });

  it.each(actions)("%s refuses a signed-in user who is not an admin, and changes nothing", async (_name, act) => {
    const { deps, memory } = as("user-1");
    expect(await act(deps)).toEqual({ ok: false, error: "Selleks on vaja administraatori õigusi." });
    expect(memory.capacityOf("DEMO-1")).toBeNull();
    expect(memory.decisionOf("Töötuba")).toBeUndefined();
  });

  it.each(actions)("%s says the tools are not set up while the store is missing (PLACEHOLDER #72, #69, #87)", async (_name, act) => {
    const deps: AdminDeps = { userId: async () => "admin-1", store: () => { throw new NotConfiguredError("x"); } };
    expect(await act(deps)).toEqual({ ok: false, error: "Administraatori tööriistad ei ole veel seadistatud." });
  });

  it.each(actions)("%s logs a store that cannot be built for another reason, and answers in Estonian", async (_name, act) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const deps: AdminDeps = { userId: async () => "admin-1", store: () => { throw new Error("no client"); } };
    expect(await act(deps)).toEqual({ ok: false, error: "Muudatust ei saanud salvestada. Proovi uuesti." });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it.each(actions)("%s logs a store failure and answers in Estonian", async (_name, act) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing: AdminStore = {
      isAdmin: async () => true,
      setRoomCapacity: async () => { throw new Error("db down"); },
      eventTypeQueue: async () => { throw new Error("db down"); },
      decideEventType: async () => { throw new Error("db down"); },
    };
    expect(await act({ userId: async () => "admin-1", store: () => failing })).toEqual({ ok: false, error: "Muudatust ei saanud salvestada. Proovi uuesti." });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});

describe("handleSetRoomCapacity", () => {
  const badCapacity = `Mahutavus peab olema täisarv 1–${ADMIN_LIMITS.maxCapacity} või tühi.`;

  it.each([
    ["the smallest", 1],
    ["a usual", 24],
    ["the largest", 10_000],
  ])("stores %s capacity", async (_name, capacity) => {
    const { deps, memory } = as();
    expect(await handleSetRoomCapacity(deps, "DEMO-1", capacity)).toEqual({ ok: true });
    expect(memory.capacityOf("DEMO-1")).toBe(capacity);
  });

  it("clears it with null, so the room is unknown again", async () => {
    const { deps, memory } = as();
    await handleSetRoomCapacity(deps, "DEMO-1", 24);
    expect(await handleSetRoomCapacity(deps, "DEMO-1", null)).toEqual({ ok: true });
    expect(memory.capacityOf("DEMO-1")).toBeNull();
  });

  it.each([
    ["0", 0],
    ["one over the limit", 10_001],
    ["negative", -5],
    ["a fraction", 24.5],
    ["NaN", Number.NaN],
    ["infinite", Number.POSITIVE_INFINITY],
    ["a string", "24"],
    ["undefined", undefined],
  ])("refuses %s, and changes nothing", async (_name, capacity) => {
    const { deps, memory } = as();
    expect(await handleSetRoomCapacity(deps, "DEMO-1", capacity)).toEqual({ ok: false, error: badCapacity });
    expect(memory.capacityOf("DEMO-1")).toBeNull();
  });

  it("trims the code and accepts one of 32 characters", async () => {
    const { deps, memory } = as();
    expect(await handleSetRoomCapacity(deps, "  DEMO-1 ", 10)).toEqual({ ok: true });
    expect(await handleSetRoomCapacity(deps, "A".repeat(32), 10)).toEqual({ ok: true });
    expect(memory.capacityOf("DEMO-1")).toBe(10);
  });

  it.each([
    ["an unknown room", "NOPE-1"],
    ["an empty code", "   "],
    ["a code of 33 characters", "A".repeat(33)],
    ["a code that is not text", 42],
  ])("says there is no such room for %s", async (_name, code) => {
    expect(await handleSetRoomCapacity(as().deps, code, 10)).toEqual({ ok: false, error: "Sellise koodiga ruumi ei ole." });
  });
});

describe("handleEventTypeQueue", () => {
  it("lists types used by at least 2 users, never seeded ones", async () => {
    expect(await handleEventTypeQueue(as().deps)).toEqual({ ok: true, queue: [{ eventType: "Töötuba", users: 2 }] });
  });
});

describe("handleDecideEventType", () => {
  it.each(["approved", "rejected"] as const)("records %s and takes the type out of the queue", async (decision) => {
    const { deps, memory } = as();
    expect(await handleDecideEventType(deps, " töötuba ", decision)).toEqual({ ok: true });
    expect(memory.decisionOf("Töötuba")).toBe(decision);
    expect(await handleEventTypeQueue(deps)).toEqual({ ok: true, queue: [] });
  });

  it.each([
    ["empty", "  ", "Ürituse tüüp peab olema 1–60 märki."],
    ["61 characters", "a".repeat(61), "Ürituse tüüp peab olema 1–60 märki."],
    ["not text", 7, "Ürituse tüüp peab olema 1–60 märki."],
  ])("refuses a type that is %s", async (_name, type, error) => {
    expect(await handleDecideEventType(as().deps, type, "approved")).toEqual({ ok: false, error });
  });

  it("accepts 60 characters, then finds it is not queued", async () => {
    expect(await handleDecideEventType(as().deps, "a".repeat(60), "approved")).toEqual({
      ok: false,
      error: "Seda tüüpi ei ole kinnitamist ootavate seas. Värskenda nimekirja.",
    });
  });

  it.each(["maybe", "", null, "APPROVED"])("refuses the decision %j", async (decision) => {
    expect(await handleDecideEventType(as().deps, "Töötuba", decision)).toEqual({ ok: false, error: "Otsus peab olema kinnitamine või tagasilükkamine." });
  });

  it.each([["a seeded type", "Seminar"], ["an already decided type", "Töötuba"]])("says %s is not waiting", async (_name, type) => {
    const { deps } = as();
    if (type === "Töötuba") await handleDecideEventType(deps, type, "rejected");
    expect(await handleDecideEventType(deps, type, "approved")).toEqual({
      ok: false,
      error: "Seda tüüpi ei ole kinnitamist ootavate seas. Värskenda nimekirja.",
    });
  });
});
