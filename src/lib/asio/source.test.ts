// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { SEARCH_DEFAULTS, createSearchSource } from "./source";
import type { AsioBooking, AsioResource } from "./types";

const room = (id: string): AsioResource => ({ kind: "room", id });
const MONDAY = "2026-11-09";

function setup(options: { budget?: number; deadlineMs?: number; checkDeadlineMs?: number } = {}) {
  let clock = 0;
  const week = vi.fn(async (resource: AsioResource, monday: string, fresh: boolean): Promise<AsioBooking[]> => [
    { id: `${resource.id}-${monday}-${fresh}`, start: "2026-11-09T08:15:00Z", end: "2026-11-09T09:45:00Z", courses: [] },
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

describe("createSearchSource, cases found by the test audit", () => {
  it("keeps its chosen budget and deadline", () => {
    expect(SEARCH_DEFAULTS).toEqual({ budget: 150, deadlineMs: 240_000, checkDeadlineMs: 250_000 });
  });

  it("allows 150 loads by default and starts no search load at 240 s", async () => {
    const { source } = setup();
    const weeks = Array.from({ length: 150 }, (_, i) => source.week(room(String(i)), MONDAY));
    await Promise.all(weeks);
    await expect(source.week(room("150"), MONDAY)).rejects.toMatchObject({ kind: "budget" });

    const late = setup();
    late.tick(239_999);
    await expect(late.source.week(room("1"), MONDAY)).resolves.toHaveLength(1);
    late.tick(1);
    await expect(late.source.week(room("2"), MONDAY)).rejects.toMatchObject({ kind: "deadline" });
  });

  it("answers a week already loaded after the budget is used up", async () => {
    const { source, week } = setup({ budget: 1 });
    await source.week(room("1"), MONDAY);
    await expect(source.week(room("1"), MONDAY)).resolves.toHaveLength(1);
    expect(week).toHaveBeenCalledTimes(1);
    expect(source.used).toBe(1);
  });

  it("rejects the fresh check of a cached week once the budget is used up", async () => {
    const { source } = setup({ budget: 1 });
    await source.week(room("1"), MONDAY);
    await expect(source.week(room("1"), MONDAY, { fresh: true })).rejects.toMatchObject({ kind: "budget" });
  });

  it("answers a later plain request with a failed fresh load", async () => {
    const { source, week } = setup();
    week.mockRejectedValueOnce(new Error("down"));
    await expect(source.week(room("1"), MONDAY, { fresh: true })).rejects.toThrow("down");
    await expect(source.week(room("1"), MONDAY)).rejects.toThrow("down");
    expect(week).toHaveBeenCalledTimes(1);
  });

  it("answers the room list after the deadline once it is loaded, and keeps a failure", async () => {
    const ok = setup({ deadlineMs: 1000 });
    await ok.source.rooms();
    ok.tick(5000);
    await expect(ok.source.rooms()).resolves.toEqual([]);

    const failing = setup();
    failing.rooms.mockRejectedValueOnce(new Error("down"));
    await expect(failing.source.rooms()).rejects.toThrow("down");
    await expect(failing.source.rooms()).rejects.toThrow("down");
    expect(failing.rooms).toHaveBeenCalledTimes(1);
  });
});

describe("createSearchSource, the final check's own deadline (#23: \"Use Vercel's 300 s\")", () => {
  it("lets a fresh load start after the search deadline, until the check deadline", async () => {
    const { source, tick } = setup({ deadlineMs: 1000, checkDeadlineMs: 2000 });
    tick(1000);
    await expect(source.week(room("1"), MONDAY)).rejects.toMatchObject({ kind: "deadline" });
    tick(999); // 1 999 ms
    await expect(source.week(room("1"), MONDAY, { fresh: true })).resolves.toHaveLength(1);
    tick(1); // 2 000 ms
    await expect(source.week(room("2"), MONDAY, { fresh: true })).rejects.toMatchObject({ kind: "deadline" });
  });

  it("starts fresh loads at the default 249.999 s but not at 250 s", async () => {
    const { source, tick } = setup();
    tick(249_999);
    await expect(source.week(room("1"), MONDAY, { fresh: true })).resolves.toHaveLength(1);
    tick(1);
    await expect(source.week(room("2"), MONDAY, { fresh: true })).rejects.toMatchObject({ kind: "deadline" });
  });
});

describe("createSearchSource, counting from the request's start", () => {
  it("counts the deadlines from startedAt, not from when the source is made", async () => {
    let clock = 10_000;
    const week = vi.fn(async (): Promise<AsioBooking[]> => []);
    // The request began at 0 ms; the source is made 10 s later.
    const source = createSearchSource({ week, rooms: async () => [] }, { now: () => clock, startedAt: 0, deadlineMs: 15_000 });
    clock = 14_999;
    await expect(source.week(room("1"), MONDAY)).resolves.toEqual([]);
    clock = 15_000;
    await expect(source.week(room("2"), MONDAY)).rejects.toMatchObject({ kind: "deadline" });
  });
});
