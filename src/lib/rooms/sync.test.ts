// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { AsioRoom } from "@/lib/asio/types";
import { createMemoryRoomStore } from "./memory-store";
import { roomStoreContract } from "./store.contract";
import { isDue, nextRefreshAt, readSyncState, refreshRooms, semesterStartsBetween, syncIfDue, toUtcInstant, type RoomCatalogueStore } from "./sync";

roomStoreContract(async (rooms) => createMemoryRoomStore(rooms));

const list: AsioRoom[] = [
  { id: "1", code: "DEMO-1", capacity: 30, restricted: false },
  { id: "2", code: "DEMO-2", capacity: null, restricted: true },
];

function deps(now: string, store = createMemoryRoomStore()) {
  const fetchRoomList = vi.fn(async () => list);
  return { store, fetchRoomList, deps: { store, fetchRoomList, now: () => now } };
}

describe("semesterStartsBetween", () => {
  it.each([
    ["2026-08-31T20:59:59Z", "2026-08-31T21:00:00Z", ["2026-08-31T21:00:00Z"]], // 1 Sep 00:00 Tallinn (UTC+3)
    ["2026-08-31T21:00:00Z", "2026-09-30T00:00:00Z", []], // starting exactly at it: already counted
    ["2027-01-31T21:59:59Z", "2027-01-31T22:00:00Z", ["2027-01-31T22:00:00Z"]], // 1 Feb 00:00 Tallinn (UTC+2)
    ["2026-07-01T00:00:00Z", "2027-03-01T00:00:00Z", ["2026-08-31T21:00:00Z", "2027-01-31T22:00:00Z"]],
    ["2026-11-01T00:00:00Z", "2026-12-31T23:59:59Z", []],
  ])("from %s to %s: %j", (from, to, starts) => {
    expect(semesterStartsBetween(from, to)).toEqual(starts);
  });
});

describe("isDue", () => {
  it.each([
    [null, "2026-11-29T10:00:00Z", true], // never synced
    ["2026-11-01T10:00:00Z", "2026-11-29T10:00:00Z", false], // 28 days
    ["2026-11-01T10:00:00Z", "2026-12-01T09:59:59Z", false], // 1 s short of 30 days
    ["2026-11-01T10:00:00Z", "2026-12-01T10:00:00Z", true], // 30 days
    ["2027-01-20T10:00:00Z", "2027-02-01T10:00:00Z", true], // 1 February passed
    ["2027-01-20T10:00:00Z", "2027-01-31T21:59:59Z", false], // 1 s before it, Tallinn time
  ])("last synced %s, now %s: %s", (last, now, due) => {
    expect(isDue(last, now)).toBe(due);
  });
});

describe("syncIfDue", () => {
  it("syncs a never-synced catalogue once, and not again on the next read", async () => {
    const { store, fetchRoomList, deps: d } = deps("2026-11-29T10:00:00Z");
    expect(await syncIfDue(d)).toBe("synced");
    expect(store.rows().map((r) => [r.code, r.capacity, r.restricted, r.active])).toEqual([
      ["DEMO-1", 30, false, true],
      ["DEMO-2", null, true, true],
    ]);
    expect(await syncIfDue(d)).toBe("not_due");
    expect(fetchRoomList).toHaveBeenCalledTimes(1);
  });

  it("does not ask ASIO again within 24 h after a failed attempt", async () => {
    const store = createMemoryRoomStore();
    const failing = { store, fetchRoomList: vi.fn(async (): Promise<AsioRoom[]> => { throw new Error("ASIO down"); }), now: () => "2026-11-29T10:00:00Z" };
    await expect(syncIfDue(failing)).rejects.toThrow("ASIO down");
    expect(await syncIfDue({ ...failing, now: () => "2026-11-30T09:59:59Z" })).toBe("tried_recently");
    expect(failing.fetchRoomList).toHaveBeenCalledTimes(1);
  });

  it("changes nothing when ASIO's list is suspiciously short", async () => {
    const store = createMemoryRoomStore(Array.from({ length: 6 }, (_, i) => ({ code: `DEMO-${i}`, asioId: String(i), capacity: 30, restricted: false, active: true, asioClass: null })));
    const short = { store, fetchRoomList: async () => list.slice(0, 2), now: () => "2026-11-29T10:00:00Z" };
    await expect(syncIfDue(short)).rejects.toMatchObject({ code: "list_too_short" });
    expect(store.rows().every((r) => r.active)).toBe(true);
    expect((await store.state()).lastSyncedAt).toBeNull();
  });
});

describe("refreshRooms", () => {
  it("refreshes, then refuses for 24 h and says when the next one is possible", async () => {
    const store = createMemoryRoomStore();
    const first = await refreshRooms({ store, fetchRoomList: async () => list, now: () => "2026-11-29T10:00:00Z" });
    expect(first).toEqual({ refreshed: true, lastSyncedAt: "2026-11-29T10:00:00Z", nextRefreshAt: "2026-11-30T10:00:00Z" });
    const fetchRoomList = vi.fn(async () => list);
    const again = await refreshRooms({ store, fetchRoomList, now: () => "2026-11-30T09:59:59Z" });
    expect(again).toEqual({ refreshed: false, lastSyncedAt: "2026-11-29T10:00:00Z", nextRefreshAt: "2026-11-30T10:00:00Z" });
    expect(fetchRoomList).not.toHaveBeenCalled();
    expect((await refreshRooms({ store, fetchRoomList, now: () => "2026-11-30T10:00:00Z" })).refreshed).toBe(true);
  });

  it("answers a refresh that ran with the stored sync time and the next allowed time (#94)", async () => {
    // ASIO takes a while: the attempt is claimed at 10:00:00, the list is stored at 10:00:40.
    const times = ["2026-11-29T10:00:00Z", "2026-11-29T10:00:40Z"];
    const store = createMemoryRoomStore();
    const answer = await refreshRooms({ store, fetchRoomList: async () => list, now: () => times.shift()! });
    expect(answer).toEqual({ refreshed: true, lastSyncedAt: "2026-11-29T10:00:40Z", nextRefreshAt: "2026-11-30T10:00:00Z" });
    expect((await store.state()).lastSyncedAt).toBe(answer.lastSyncedAt); // what a later read says
  });

  it("shares the 24 h with the lazy sync: a refresh right after it is refused", async () => {
    const store = createMemoryRoomStore();
    await syncIfDue({ store, fetchRoomList: async () => list, now: () => "2026-11-29T10:00:00Z" });
    expect((await refreshRooms({ store, fetchRoomList: async () => list, now: () => "2026-11-29T12:00:00Z" })).refreshed).toBe(false);
  });
});

describe("nextRefreshAt (#94)", () => {
  it.each([
    ["never tried", null, "2026-11-29T10:00:00Z", null],
    ["right after an attempt", "2026-11-29T10:00:00Z", "2026-11-29T10:00:00Z", "2026-11-30T10:00:00Z"],
    ["a second before 24 h", "2026-11-29T10:00:00Z", "2026-11-30T09:59:59Z", "2026-11-30T10:00:00Z"],
    ["at 24 h, which the claim allows", "2026-11-29T10:00:00Z", "2026-11-30T10:00:00Z", null],
    ["after 24 h", "2026-11-29T10:00:00Z", "2026-12-05T00:00:00Z", null],
    ["across Tallinn's spring change: 24 h, not one calendar day", "2027-03-27T10:00:00Z", "2027-03-28T00:00:00Z", "2027-03-28T10:00:00Z"],
    ["as Postgres returns it", "2026-11-29T10:00:00.500+00:00", "2026-11-29T11:00:00Z", "2026-11-30T10:00:00Z"],
  ] as const)("%s", (_name, lastAttemptAt, now, next) => {
    expect(nextRefreshAt(lastAttemptAt, now)).toBe(next);
  });
});

describe("readSyncState (#94)", () => {
  const storeWith = (state: Awaited<ReturnType<RoomCatalogueStore["state"]>>): RoomCatalogueStore => ({
    ...createMemoryRoomStore(),
    state: async () => state,
  });

  it("reads the state as UTC instants without starting a sync", async () => {
    const store = storeWith({ lastSyncedAt: "2026-11-29T10:00:40.123+00:00", lastAttemptAt: "2026-11-29T10:00:00+00:00" });
    expect(await readSyncState(store, "2026-11-29T12:00:00Z")).toEqual({
      lastSyncedAt: "2026-11-29T10:00:40Z",
      nextRefreshAt: "2026-11-30T10:00:00Z",
    });
  });

  it("says never synced and allowed now for a new store", async () => {
    expect(await readSyncState(createMemoryRoomStore(), "2026-11-29T12:00:00Z")).toEqual({ lastSyncedAt: null, nextRefreshAt: null });
  });

  it("keeps the last sync after a failed attempt, and waits 24 h from the attempt", async () => {
    const store = storeWith({ lastSyncedAt: "2026-11-01T08:00:00Z", lastAttemptAt: "2026-11-29T10:00:00Z" });
    expect(await readSyncState(store, "2026-11-29T12:00:00Z")).toEqual({
      lastSyncedAt: "2026-11-01T08:00:00Z",
      nextRefreshAt: "2026-11-30T10:00:00Z",
    });
  });

  it("agrees with a refresh that ran", async () => {
    const store = createMemoryRoomStore();
    const answer = await refreshRooms({ store, fetchRoomList: async () => list, now: () => "2026-11-29T10:00:00Z" });
    expect(await readSyncState(store, "2026-11-29T10:00:00Z")).toEqual({
      lastSyncedAt: answer.lastSyncedAt,
      nextRefreshAt: answer.nextRefreshAt,
    });
  });
});

describe("toUtcInstant", () => {
  it.each([
    ["2026-11-29T10:00:00.123Z", "2026-11-29T10:00:00Z"],
    ["2026-11-29T10:00:00+00:00", "2026-11-29T10:00:00Z"], // as Postgres returns timestamptz
    ["2026-11-29T12:00:00+02:00", "2026-11-29T10:00:00Z"],
    [Date.parse("2026-11-29T10:00:00Z"), "2026-11-29T10:00:00Z"],
  ])("%s → %s", (input, utc) => {
    expect(toUtcInstant(input)).toBe(utc);
  });

  it("normalises what the store returns before answering a refused refresh", async () => {
    const store = createMemoryRoomStore();
    await store.claimAttempt("2026-11-29T10:00:00.500Z", 0);
    const answer = await refreshRooms({ store, fetchRoomList: async () => list, now: () => "2026-11-29T11:00:00Z" });
    expect(answer.nextRefreshAt).toBe("2026-11-30T10:00:00Z");
  });
});

describe("room classes through a sync (#68)", () => {
  it("sets an ARV room's complexity, and a later sync without a rule for its class leaves it as it is", async () => {
    const store = createMemoryRoomStore();
    const list = (asioClass: string | null) => async () => [{ id: "1", code: "A-406", capacity: 35, restricted: false, asioClass }];
    await refreshRooms({ store, fetchRoomList: list("ARV"), now: () => "2026-12-01T10:00:00Z" });
    expect(store.complexityOf("A-406")).toBe("institute_permission");
    expect(store.rows()[0]).toMatchObject({ restricted: true, asioClass: "ARV" });
    await refreshRooms({ store, fetchRoomList: list("AUD31-40"), now: () => "2026-12-02T10:00:00Z" });
    // #68 Unconfirmed: a class default is never cleared; #69's override columns will tell them apart.
    expect(store.complexityOf("A-406")).toBe("institute_permission");
    expect(store.rows()[0]).toMatchObject({ restricted: false, asioClass: "AUD31-40" });
  });
});

describe("class rules from the store (#74)", () => {
  const room = (code: string, asioClass: string): AsioRoom => ({ id: code, code, capacity: 20, restricted: false, asioClass });
  const listed = [room("A-1", "ARV"), room("V-1", "VÄLIS")];

  it("asks ASIO for the pages of the classes that are not synced, and stores their places with their class", async () => {
    const store = createMemoryRoomStore();
    const fetchRoomList = vi.fn<(unsynced: string[]) => Promise<AsioRoom[]>>(async () => listed);
    await refreshRooms({ store, fetchRoomList, now: () => "2026-12-02T10:00:00Z" });
    expect(fetchRoomList).toHaveBeenCalledWith(["VÄLIS"]);
    // Listed, so active here; rooms_effective reads V-1 as inactive by its class (#69).
    expect(store.rows().map((r) => [r.code, r.asioClass, r.active])).toEqual([
      ["A-1", "ARV", true],
      ["V-1", "VÄLIS", true],
    ]);
  });

  it("follows an admin's rules: VÄLIS synced, ARV not (\"Editable for all\")", async () => {
    const rules = {
      ARV: { complexity: "contact_owner" as const, restricted: false, synced: false },
      VÄLIS: { complexity: null, restricted: true, synced: true },
    };
    const store = createMemoryRoomStore([], rules);
    const fetchRoomList = vi.fn<(unsynced: string[]) => Promise<AsioRoom[]>>(async () => listed);
    await refreshRooms({ store, fetchRoomList, now: () => "2026-12-02T10:00:00Z" });
    expect(fetchRoomList).toHaveBeenCalledWith(["ARV"]);
    expect(store.rows()).toEqual([
      expect.objectContaining({ code: "A-1", restricted: false, asioClass: "ARV" }),
      expect.objectContaining({ code: "V-1", restricted: true, asioClass: "VÄLIS" }),
    ]);
  });

  it("asks for no required page when every class is synced", async () => {
    const store = createMemoryRoomStore([], { ARV: { complexity: null, restricted: false, synced: true } });
    const fetchRoomList = vi.fn<(unsynced: string[]) => Promise<AsioRoom[]>>(async () => listed);
    await refreshRooms({ store, fetchRoomList, now: () => "2026-12-02T10:00:00Z" });
    expect(fetchRoomList).toHaveBeenCalledWith([]);
  });
});
