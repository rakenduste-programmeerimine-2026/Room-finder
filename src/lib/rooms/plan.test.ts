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
});

describe("planRoomSync", () => {
  it("adds new rooms and updates known ones by code, with ASIO's capacity and restriction", () => {
    const plan = planRoomSync([row("DEMO-1", "1", true, 20)], [asio("1", "DEMO-1", 25, true), asio("2", "DEMO-2", null)]);
    expect(plan.upserts).toEqual([
      { code: "DEMO-1", asioId: "1", capacity: 25, restricted: true },
      { code: "DEMO-2", asioId: "2", capacity: null, restricted: false }, // unknown stays unknown, never 0
    ]);
    expect(plan.deactivate).toEqual([]);
    expect(plan.counts).toEqual({ added: 1, updated: 1, renamed: 0, deactivated: 0 });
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
    expect(plan.upserts).toContainEqual({ code: "DEMO-1A", asioId: "1", capacity: 30, restricted: false });
    expect(plan.counts).toEqual({ added: 1, updated: 1, renamed: 1, deactivated: 1 });
  });

  it("frees the id of an already inactive row when ASIO lists it under a new code", () => {
    const plan = planRoomSync([row("DEMO-1", "1", false), row("DEMO-9", "9")], [asio("1", "DEMO-1A"), asio("9", "DEMO-9")]);
    expect(plan.deactivate).toEqual([{ code: "DEMO-1", clearAsioId: true }]);
  });

  it("leaves rooms without an ASIO id alone, and adopts one whose code ASIO lists", () => {
    const plan = planRoomSync([row("SEED-1", null), row("DEMO-5", null), row("DEMO-1", "1")], [asio("1", "DEMO-1"), asio("5", "DEMO-5")]);
    expect(plan.deactivate).toEqual([]); // SEED-1 stays as it is
    expect(plan.upserts).toContainEqual({ code: "DEMO-5", asioId: "5", capacity: 30, restricted: false });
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
