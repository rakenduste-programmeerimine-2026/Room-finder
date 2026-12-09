// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  ADMIN_LIMITS,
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
} from "./server";
import { createMemoryAdminStore, type AdminStore } from "./store";

const seed = {
  admins: ["admin-1"],
  rooms: ["DEMO-1", "A".repeat(32), { code: "A-406", asioClass: "ARV", capacity: 35 }],
  classRules: { ARV: { complexity: "institute_permission" as const, restricted: true, synced: true } },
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
    ["listRooms", (d: AdminDeps) => handleListRooms(d)],
    ["classRules", (d: AdminDeps) => handleClassRules(d)],
    ["saveClassRule", (d: AdminDeps) => handleSaveClassRule(d, "ARV", { complexity: null, restricted: false, synced: true })],
    ["setRoomOverrides", (d: AdminDeps) => handleSetRoomOverrides(d, "A-406", { complexity: "other", restricted: null })],
    ["getSemesterSafeUntil", (d: AdminDeps) => handleGetSemesterSafeUntil(d)],
    ["setSemesterSafeUntil", (d: AdminDeps) => handleSetSemesterSafeUntil({ ...d, now: () => "2026-12-09T10:00:00Z" }, "2027-01-04T22:00:00Z")],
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

  it.each(actions)("%s says the tools are not set up without Supabase settings, even without a session", async (_name, act) => {
    const deps: AdminDeps = { userId: async () => null, store: () => { throw new NotConfiguredError("x"); } };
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
      classRules: async () => { throw new Error("db down"); },
      saveClassRule: async () => { throw new Error("db down"); },
      setRoomOverrides: async () => { throw new Error("db down"); },
      rooms: async () => { throw new Error("db down"); },
      semesterSafeUntil: async () => { throw new Error("db down"); },
      setSemesterSafeUntil: async () => { throw new Error("db down"); },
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

describe("handleListRooms and handleClassRules", () => {
  it("lists rooms with effective values and the class rules", async () => {
    const { deps } = as();
    const rooms = await handleListRooms(deps);
    expect(rooms.ok && rooms.rooms.find((r) => r.code === "A-406")).toMatchObject({ complexity: "institute_permission", restricted: true, capacity: 35 });
    expect(await handleClassRules(deps)).toEqual({ ok: true, rules: seed.classRules });
  });
});

describe("handleSaveClassRule", () => {
  const rule = { complexity: "contact_owner", restricted: false, synced: false };

  it("saves a rule, trimming the class, and the class's rooms follow at once", async () => {
    const { deps, memory } = as();
    expect(await handleSaveClassRule(deps, " ARV ", rule)).toEqual({ ok: true });
    expect((await memory.rooms()).find((r) => r.code === "A-406")).toMatchObject({ complexity: "contact_owner", restricted: false, active: false });
  });

  it("keeps only the rule's own fields", async () => {
    const { deps, memory } = as();
    await handleSaveClassRule(deps, "ARV", { ...rule, extra: "ignored" });
    expect((await memory.classRules()).ARV).toEqual(rule);
  });

  it.each([
    ["a class ASIO does not list", "NEW"],
    ["an empty class", "  "],
    ["a class of 33 characters", "A".repeat(33)],
    ["a class that is not text", 4],
  ])("refuses %s", async (_name, asioClass) => {
    expect(await handleSaveClassRule(as().deps, asioClass, rule)).toEqual({ ok: false, error: "Sellist ruumiklassi ASIO ei loetle." });
  });

  it.each([
    ["an unknown complexity", { ...rule, complexity: "easy" }],
    ["a missing restricted", { complexity: null, synced: true }],
    ["restricted as text", { ...rule, restricted: "yes" }],
    ["synced as null", { ...rule, synced: null }],
    ["no rule", null],
    ["a rule that is text", "ARV"],
  ])("refuses %s", async (_name, bad) => {
    const { deps, memory } = as();
    expect(await handleSaveClassRule(deps, "ARV", bad)).toEqual({
      ok: false,
      error: "Reeglis peab olema keerukusklass või tühi, piiratud jah/ei ja sünkroonitav jah/ei.",
    });
    expect((await memory.classRules()).ARV).toEqual(seed.classRules.ARV);
  });
});

describe("handleSetRoomOverrides", () => {
  it.each([
    ["both set", { complexity: "other", restricted: false }, { complexity: "other", restricted: false }],
    ["complexity only", { complexity: "google_form", restricted: null }, { complexity: "google_form", restricted: true }],
    ["both cleared", { complexity: null, restricted: null }, { complexity: "institute_permission", restricted: true }],
  ] as const)("stores %s", async (_name, overrides, effective) => {
    const { deps, memory } = as();
    expect(await handleSetRoomOverrides(deps, "A-406", overrides)).toEqual({ ok: true });
    expect((await memory.rooms()).find((r) => r.code === "A-406")).toMatchObject(effective);
  });

  it.each([
    ["an unknown complexity", { complexity: "hard", restricted: null }],
    ["restricted as text", { complexity: null, restricted: "no" }],
    ["a missing restricted", { complexity: null }],
    ["no overrides", undefined],
  ])("refuses %s", async (_name, bad) => {
    expect(await handleSetRoomOverrides(as().deps, "A-406", bad)).toEqual({
      ok: false,
      error: "Erisustes peab olema keerukusklass või tühi ning piiratud jah, ei või tühi.",
    });
  });

  it.each([["an unknown room", "NOPE-1"], ["a code of 33 characters", "A".repeat(33)]])("says there is no such room for %s", async (_name, code) => {
    expect(await handleSetRoomOverrides(as().deps, code, { complexity: null, restricted: null })).toEqual({ ok: false, error: "Sellise koodiga ruumi ei ole." });
  });
});

describe("the next-semester warning date (#82, #102)", () => {
  const now = () => "2026-12-09T10:00:00Z"; // Wednesday 9 December, 12:00 in Tallinn

  it("reads null until an admin sets a date, then the date", async () => {
    const { deps } = as();
    expect(await handleGetSemesterSafeUntil(deps)).toEqual({ ok: true, safeUntil: null });
    expect(await handleSetSemesterSafeUntil({ ...deps, now }, "2027-01-04T22:00:00Z")).toEqual({ ok: true });
    expect(await handleGetSemesterSafeUntil(deps)).toEqual({ ok: true, safeUntil: "2027-01-04T22:00:00Z" });
    expect(await handleSetSemesterSafeUntil({ ...deps, now }, null)).toEqual({ ok: true });
    expect(await handleGetSemesterSafeUntil(deps)).toEqual({ ok: true, safeUntil: null });
  });

  it.each([
    ["tomorrow's Tallinn midnight (winter, +02:00)", "2026-12-09T22:00:00Z", true],
    ["a summer Tallinn midnight (+03:00)", "2027-06-30T21:00:00Z", true],
    ["the day after the spring change (29 March 2027)", "2027-03-28T21:00:00Z", true],
    ["today's Tallinn midnight", "2026-12-08T22:00:00Z", false],
    ["a past day", "2026-01-01T22:00:00Z", false],
    ["UTC midnight, which is 02:00 in Tallinn", "2027-01-05T00:00:00Z", false],
    ["a summer instant with the winter offset", "2027-06-30T22:00:00Z", false],
    ["text that is no instant", "huomenna", false],
    ["a number", 1_799_999_999_000, false],
  ])("takes %s: %s", async (_label, at, ok) => {
    const { deps } = as();
    const result = await handleSetSemesterSafeUntil({ ...deps, now }, at);
    expect(result.ok).toBe(ok);
    if (!ok) expect(result).toEqual({ ok: false, error: "Hoiatuse kuupäev peab olema tulevikus (Tallinna kesköö) või tühi." });
  });
});
