// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createSearchSource } from "./source";
import type { AsioBooking, AsioResource } from "./types";

const room = (id: string): AsioResource => ({ kind: "room", id });
const MONDAY = "2026-11-09";

function setup(options: { budget?: number; deadlineMs?: number } = {}) {
  let clock = 0;
  const week = vi.fn(async (resource: AsioResource, monday: string, fresh: boolean): Promise<AsioBooking[]> => [
    { id: `${resource.id}-${monday}-${fresh}`, start: "2026-11-09T08:15:00Z", end: "2026-11-09T09:45:00Z", course: null },
  ]);
  const rooms = vi.fn(async () => []);
  const source = createSearchSource({ week, rooms }, { ...options, now: () => clock });
  return { source, week, rooms, tick: (ms: number) => (clock += ms) };
}

describe("createSearchSource", () => {
  it("counts every load, cached or not, up to the budget", async () => {
    const { source } = setup({ budget: 2 });
    await source.week(room("1"), MONDAY);
    await source.week(room("2"), MONDAY);
    expect(source.used).toBe(2);
    await expect(source.week(room("3"), MONDAY)).rejects.toMatchObject({ kind: "budget" });
    expect(source.used).toBe(2);
  });

  it("loads a week once per search, even when asked twice at the same time", async () => {
    const { source, week } = setup();
    const [a, b] = await Promise.all([source.week(room("1"), MONDAY), source.week(room("1"), MONDAY)]);
    await source.week(room("1"), MONDAY);
    expect(a).toBe(b);
    expect(week).toHaveBeenCalledTimes(1);
    expect(source.used).toBe(1);
  });

  it("re-fetches fresh once, and then answers every request with it", async () => {
    const { source, week } = setup();
    await source.week(room("1"), MONDAY);
    const fresh = await source.week(room("1"), MONDAY, { fresh: true });
    expect(await source.week(room("1"), MONDAY, { fresh: true })).toBe(fresh);
    expect(await source.week(room("1"), MONDAY)).toBe(fresh);
    expect(week.mock.calls.map((call) => call[2])).toEqual([false, true]);
    expect(source.used).toBe(2);
  });

  it("keeps rooms, groups and weeks apart", async () => {
    const { source, week } = setup();
    await source.week(room("1"), MONDAY);
    await source.week({ kind: "group", id: "1" }, MONDAY);
    await source.week(room("1"), "2026-11-16");
    expect(week).toHaveBeenCalledTimes(3);
  });

  it("starts no load after the deadline", async () => {
    const { source, tick } = setup({ deadlineMs: 1000 });
    tick(999);
    await source.week(room("1"), MONDAY);
    tick(1);
    await expect(source.week(room("2"), MONDAY)).rejects.toMatchObject({ kind: "deadline" });
    // A week already loaded is still answered.
    await expect(source.week(room("1"), MONDAY)).resolves.toHaveLength(1);
  });

  it.each(["2026-11-08", "2026-11-10", "2026-02-30"])("rejects %s, which is not a Monday", async (date) => {
    const { source, week } = setup();
    await expect(source.week(room("1"), date)).rejects.toBeInstanceOf(RangeError);
    expect(week).not.toHaveBeenCalled();
  });

  it("loads the room list once per search, without counting it", async () => {
    const { source, rooms } = setup({ budget: 0 });
    await source.rooms();
    await source.rooms();
    expect(rooms).toHaveBeenCalledTimes(1);
    expect(source.used).toBe(0);
  });

  it("starts no room list load after the deadline", async () => {
    const { source, rooms, tick } = setup({ deadlineMs: 1000 });
    tick(1000);
    await expect(source.rooms()).rejects.toMatchObject({ kind: "deadline" });
    expect(rooms).not.toHaveBeenCalled();
  });

  it("remembers a failed week for the rest of the search", async () => {
    const { source, week } = setup();
    week.mockRejectedValueOnce(new Error("down"));
    await expect(source.week(room("1"), MONDAY)).rejects.toThrow("down");
    await expect(source.week(room("1"), MONDAY)).rejects.toThrow("down");
    expect(week).toHaveBeenCalledTimes(1);
  });
});
