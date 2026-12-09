// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AsioRoom } from "@/lib/asio/types";
import { planRoomSync, type SyncedRoom } from "./plan";

const asio = (id: string, code: string, capacity: number | null = 30, restricted = false): AsioRoom => ({ id, code, capacity, restricted });
const row = (code: string, asioId: string | null, active = true, capacity: number | null = 30): SyncedRoom => ({
  code,
  asioId,
  capacity,
  restricted: false,
  active,
  asioClass: null,
});

describe("planRoomSync", () => {
  it("adds new rooms and updates known ones by code, with ASIO's capacity and restriction", () => {
    const plan = planRoomSync([row("DEMO-1", "1", true, 20)], [asio("1", "DEMO-1", 25, true), asio("2", "DEMO-2", null)]);
    expect(plan.upserts).toEqual([
      { code: "DEMO-1", asioId: "1", capacity: 25, restricted: true, asioRestricted: true, asioClass: null },
      { code: "DEMO-2", asioId: "2", capacity: null, restricted: false, asioRestricted: false, asioClass: null }, // unknown stays unknown, never 0
    ]);
    expect(plan.deactivate).toEqual([]);
    expect(plan.counts).toEqual({ added: 1, updated: 1, renamed: 0, deactivated: 0, leftOut: 0 });
  });

  it("marks a room ASIO no longer lists inactive and keeps its id for a later return (#54: Keep, mark inactive)", () => {
    const plan = planRoomSync([row("DEMO-1", "1"), row("DEMO-2", "2")], [asio("1", "DEMO-1")]);
    expect(plan.deactivate).toEqual([{ code: "DEMO-2", clearAsioId: false }]);
    expect(plan.counts.deactivated).toBe(1);
  });

  it("reactivates a room ASIO lists again", () => {
    const plan = planRoomSync([row("DEMO-1", "1"), row("DEMO-2", "2", false)], [asio("1", "DEMO-1"), asio("2", "DEMO-2")]);
    expect(plan.upserts.map((u) => u.code)).toEqual(["DEMO-1", "DEMO-2"]);
    expect(plan.deactivate).toEqual([]);
  });

  it("turns a renamed room into a new room and the old one inactive, moving the id (#54: New room, old inactive)", () => {
    const plan = planRoomSync([row("DEMO-1", "1"), row("DEMO-9", "9")], [asio("1", "DEMO-1A"), asio("9", "DEMO-9")]);
    expect(plan.deactivate).toEqual([{ code: "DEMO-1", clearAsioId: true }]);
    expect(plan.upserts).toContainEqual({ code: "DEMO-1A", asioId: "1", capacity: 30, restricted: false, asioRestricted: false, asioClass: null });
    expect(plan.counts).toEqual({ added: 1, updated: 1, renamed: 1, deactivated: 1, leftOut: 0 });
  });

  it("frees the id of an already inactive row when ASIO lists it under a new code", () => {
    const plan = planRoomSync([row("DEMO-1", "1", false), row("DEMO-9", "9")], [asio("1", "DEMO-1A"), asio("9", "DEMO-9")]);
    expect(plan.deactivate).toEqual([{ code: "DEMO-1", clearAsioId: true }]);
  });

  it("leaves rooms without an ASIO id alone, and adopts one whose code ASIO lists", () => {
    const plan = planRoomSync([row("SEED-1", null), row("DEMO-5", null), row("DEMO-1", "1")], [asio("1", "DEMO-1"), asio("5", "DEMO-5")]);
    expect(plan.deactivate).toEqual([]); // SEED-1 stays as it is
    expect(plan.upserts).toContainEqual({ code: "DEMO-5", asioId: "5", capacity: 30, restricted: false, asioRestricted: false, asioClass: null });
    expect(plan.counts.updated).toBe(2);
  });

  it.each([
    [4, 2, true], // 2 of 4: exactly half, trusted
    [4, 1, false], // 1 of 4: fewer than half
    [3, 1, false], // 1 of 3
    [3, 2, true],
    [0, 0, true], // first sync: nothing to compare with
  ])("with %i active synced rooms, a list of %i is trusted: %s", (active, listed, trusted) => {
    const current = Array.from({ length: active }, (_, i) => row(`DEMO-${i}`, String(i)));
    const list = Array.from({ length: listed }, (_, i) => asio(String(i), `DEMO-${i}`));
    if (trusted) expect(() => planRoomSync(current, list)).not.toThrow();
    else expect(() => planRoomSync(current, list)).toThrow(expect.objectContaining({ code: "list_too_short" }));
  });

  it("does not count inactive rooms when judging the list's length", () => {
    const current = [row("DEMO-1", "1"), ...Array.from({ length: 10 }, (_, i) => row(`OLD-${i}`, `o${i}`, false))];
    expect(() => planRoomSync(current, [asio("1", "DEMO-1")])).not.toThrow();
  });

  it("frees ids that ASIO moved between two codes it still lists (found by the compliance review)", () => {
    // X held id 1 and Y id 2; ASIO now lists X with 2 and Y with 1.
    const plan = planRoomSync([row("DEMO-X", "1"), row("DEMO-Y", "2")], [asio("2", "DEMO-X"), asio("1", "DEMO-Y")]);
    expect(plan.release.sort()).toEqual(["DEMO-X", "DEMO-Y"]);
    expect(plan.deactivate).toEqual([]);
  });
});

describe("planRoomSync with ASIO room classes (#68)", () => {
  const inClass = (id: string, code: string, asioClass: string | null | undefined, restricted = false): AsioRoom => ({
    ...asio(id, code, 30, restricted),
    ...(asioClass === undefined ? {} : { asioClass }),
  });

  it("gives ARV rooms institute permission and the restriction, and writes no complexity for AUD", () => {
    const plan = planRoomSync([], [inClass("1", "A-406", "ARV"), inClass("2", "A-006", "AUD21-25"), inClass("3", "M-aatr", "ÜLD")]);
    expect(plan.upserts).toEqual([
      { code: "A-406", asioId: "1", capacity: 30, restricted: true, asioRestricted: false, asioClass: "ARV", complexity: "institute_permission" },
      { code: "A-006", asioId: "2", capacity: 30, restricted: false, asioRestricted: false, asioClass: "AUD21-25" },
      { code: "M-aatr", asioId: "3", capacity: 30, restricted: true, asioRestricted: false, asioClass: "ÜLD", complexity: "contact_owner" },
    ]);
  });

  it("keeps a room's own '*' in a class without restrictions", () => {
    expect(planRoomSync([], [inClass("1", "A-002", "AUDyle100", true)]).upserts[0]).toMatchObject({ restricted: true, asioRestricted: true });
  });

  it("tells the room's own '*' apart from its class's (#69: no override lifts the own one)", () => {
    expect(planRoomSync([], [inClass("1", "A-406", "ARV")]).upserts[0]).toMatchObject({ restricted: true, asioRestricted: false });
  });

  it("stores VÄLIS places as listed; rooms_effective reads them as inactive (#74: \"Immediately\", 2026-12-09: \"Switch now\")", () => {
    const current = [row("A-006", "2"), { ...row("KUMU", "50"), asioClass: "VÄLIS" }];
    const plan = planRoomSync(current, [inClass("2", "A-006", "AUD21-25"), inClass("50", "KUMU", "VÄLIS"), inClass("51", "TTÜ", "VÄLIS")]);
    expect(plan.upserts.map((u) => u.code)).toEqual(["A-006", "KUMU", "TTÜ"]);
    expect(plan.deactivate).toEqual([]);
    expect(plan.counts).toMatchObject({ added: 1, updated: 2, deactivated: 0, leftOut: 2 });
  });

  it("keeps the previous class of a room the class pages did not cover this time", () => {
    const current = [{ ...row("A-406", "1"), asioClass: "ARV" }, { ...row("KUMU", "50"), asioClass: "VÄLIS" }];
    const plan = planRoomSync(current, [inClass("1", "A-406", undefined), inClass("50", "KUMU", undefined), inClass("7", "NEW-1", undefined)]);
    expect(plan.upserts).toEqual([
      { code: "A-406", asioId: "1", capacity: 30, restricted: true, asioRestricted: false, asioClass: "ARV", complexity: "institute_permission" },
      { code: "KUMU", asioId: "50", capacity: 30, restricted: true, asioRestricted: false, asioClass: "VÄLIS" },
      { code: "NEW-1", asioId: "7", capacity: 30, restricted: false, asioRestricted: false, asioClass: null },
    ]);
  });

  it("clears the class of a room the pages list under none", () => {
    const plan = planRoomSync([{ ...row("A-406", "1"), asioClass: "ARV" }], [inClass("1", "A-406", null)]);
    expect(plan.upserts[0]).toEqual({ code: "A-406", asioId: "1", capacity: 30, restricted: false, asioRestricted: false, asioClass: null });
  });

  it("follows the rules it is given (admins will edit them, #74)", () => {
    const rules = { "AUD10-20": { complexity: "google_form" as const, restricted: false, synced: true } };
    expect(planRoomSync([], [inClass("1", "A-007", "AUD10-20")], rules).upserts[0].complexity).toBe("google_form");
  });
});

describe("the list-length check with admin rules (#74 \"Editable for all\")", () => {
  const synced = (code: string, asioClass: string): SyncedRoom => ({ code, asioId: code, capacity: 20, restricted: false, active: true, asioClass });
  const listedRoom = (code: string, asioClass: string): AsioRoom => ({ id: code, code, capacity: 20, restricted: false, asioClass });
  const aud = Array.from({ length: 6 }, (_, i) => `AUD-${i}`);
  const current = [...aud.map((c) => synced(c, "AUD10-20")), synced("ARV-1", "ARV"), synced("ARV-2", "ARV")];
  const listed = [...aud.map((c) => listedRoom(c, "AUD10-20")), listedRoom("ARV-1", "ARV"), listedRoom("ARV-2", "ARV")];

  it("does not take a big class an admin stopped syncing for a cut-off list, and keeps its rooms listed", () => {
    const rules = { "AUD10-20": { complexity: null, restricted: false, synced: false } };
    const plan = planRoomSync(current, listed, rules);
    expect(plan.deactivate).toEqual([]);
    expect(plan.upserts).toHaveLength(8);
    expect(plan.counts.leftOut).toBe(6);
  });

  it("still refuses a list cut to under half, whatever the rules", () => {
    const rules = { "AUD10-20": { complexity: null, restricted: false, synced: false } };
    expect(() => planRoomSync(current, listed.slice(0, 3), rules)).toThrow(expect.objectContaining({ code: "list_too_short" }));
  });

  it("does not count never-synced places (VÄLIS) towards the list's length", () => {
    const valis = Array.from({ length: 20 }, (_, i) => listedRoom(`V-${i}`, "VÄLIS"));
    expect(() => planRoomSync(current, [listedRoom("ARV-1", "ARV"), ...valis])).toThrow(expect.objectContaining({ code: "list_too_short" }));
  });
});
