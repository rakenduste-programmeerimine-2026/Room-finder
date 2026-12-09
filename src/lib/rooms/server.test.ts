// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AsioRoom } from "@/lib/asio/types";
import { createMemoryRoomStore } from "./memory-store";

// "server-only" throws outside a React Server environment; Vitest is neither.
vi.mock("server-only", () => ({}));
const { NotConfiguredError, handleRefresh, handleSyncState, roomStore, syncRoomsIfDueAfter } = await import("./server");

afterEach(() => vi.unstubAllEnvs());

const list: AsioRoom[] = [{ id: "1", code: "DEMO-1", capacity: 30, restricted: false }];
const at = () => "2026-11-29T10:00:00Z";

describe("handleRefresh", () => {
  it("refreshes for a user with a session", async () => {
    const store = createMemoryRoomStore();
    expect(await handleRefresh({ userId: async () => "u1", store: () => store, fetchRoomList: async () => list, now: at })).toEqual({
      ok: true,
      refreshed: true,
      lastSyncedAt: "2026-11-29T10:00:00Z",
      nextRefreshAt: "2026-11-30T10:00:00Z",
    });
  });

  it.each([
    ["no session", { userId: async () => null }, "Seanss puudub. Laadi leht uuesti."],
    ["no secret key in the server environment (#57)", { store: () => { vi.stubEnv("SUPABASE_SECRET_KEY", ""); return roomStore(); } }, "Ruumide nimekirja uuendamine ei ole veel seadistatud."],
    [
      "ASIO down",
      { fetchRoomList: async (): Promise<AsioRoom[]> => { throw new Error("down"); } },
      "Ruumide nimekirja uuendamine ebaõnnestus. Proovi homme uuesti.",
    ],
  ] as const)("answers %s with an Estonian message", async (_name, overrides, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = createMemoryRoomStore();
    const result = await handleRefresh({ userId: async () => "u1", store: () => store, fetchRoomList: async () => list, now: at, ...overrides });
    expect(result).toEqual({ ok: false, error });
  });

  it("says when ASIO's list looked truncated and was not used", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = createMemoryRoomStore(Array.from({ length: 4 }, (_, i) => ({ code: `DEMO-${i}`, asioId: String(i), capacity: 30, restricted: false, active: true, asioClass: null })));
    const result = await handleRefresh({ userId: async () => "u1", store: () => store, fetchRoomList: async () => list, now: at });
    expect(result).toEqual({ ok: false, error: "ASIO ruumide nimekiri tundub poolik, seega jäeti see kasutamata. Proovi homme uuesti." });
  });
});

describe("handleSyncState (#94)", () => {
  it("reads the state without a session and without starting a sync", async () => {
    const store = createMemoryRoomStore();
    await handleRefresh({ userId: async () => "u1", store: () => store, fetchRoomList: async () => list, now: at });
    const claim = vi.spyOn(store, "claimAttempt");
    const apply = vi.spyOn(store, "apply");
    expect(await handleSyncState({ store: () => store, now: () => "2026-11-29T12:00:00Z" })).toEqual({
      ok: true,
      state: { lastSyncedAt: "2026-11-29T10:00:00Z", nextRefreshAt: "2026-11-30T10:00:00Z" },
    });
    expect(claim).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it("answers not known while there is no secret key in the server environment (#57)", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(await handleSyncState()).toEqual({ ok: true, state: null });
  });

  it("answers a failed read with an Estonian message and logs the details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = { ...createMemoryRoomStore(), state: async () => { throw new Error("db down"); } };
    expect(await handleSyncState({ store: () => store })).toEqual({
      ok: false,
      error: "Ruumide nimekirja uuendamise aega ei õnnestunud lugeda.",
    });
    expect(log).toHaveBeenCalledWith("Room sync state read failed", expect.any(Error));
  });
});

describe("handleRefresh's onRefreshed (the catalogue refresh, #48)", () => {
  const base = { userId: async () => "u1", fetchRoomList: async () => list, now: at };

  it("runs once after a refresh that ran and succeeded", async () => {
    const onRefreshed = vi.fn();
    const store = createMemoryRoomStore();
    expect(await handleRefresh({ ...base, store: () => store, onRefreshed })).toMatchObject({ ok: true, refreshed: true });
    expect(onRefreshed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["1 ms under 24 h after the last attempt: the gate refuses", "2026-11-30T09:59:59.999Z", false],
    ["exactly 24 h after the last attempt: the gate opens", "2026-11-30T10:00:00Z", true],
  ] as const)("%s", async (_name, second, runs) => {
    const store = createMemoryRoomStore();
    await handleRefresh({ ...base, store: () => store });
    const onRefreshed = vi.fn();
    expect(await handleRefresh({ ...base, store: () => store, now: () => second, onRefreshed })).toMatchObject({ ok: true, refreshed: runs });
    expect(onRefreshed).toHaveBeenCalledTimes(runs ? 1 : 0);
  });

  it.each([
    ["no session", { userId: async () => null }],
    ["not configured (#57)", { store: () => { vi.stubEnv("SUPABASE_SECRET_KEY", ""); return roomStore(); } }],
    ["ASIO down", { fetchRoomList: async (): Promise<AsioRoom[]> => { throw new Error("down"); } }],
  ] as const)("does not run when the refresh fails: %s", async (_name, overrides) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onRefreshed = vi.fn();
    const store = createMemoryRoomStore();
    expect(await handleRefresh({ ...base, store: () => store, onRefreshed, ...overrides })).toMatchObject({ ok: false });
    expect(onRefreshed).not.toHaveBeenCalled();
  });

  it("does not run when ASIO's list looked truncated and was not used", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onRefreshed = vi.fn();
    const store = createMemoryRoomStore(Array.from({ length: 4 }, (_, i) => ({ code: `DEMO-${i}`, asioId: String(i), capacity: 30, restricted: false, active: true, asioClass: null })));
    expect(await handleRefresh({ ...base, store: () => store, onRefreshed })).toMatchObject({ ok: false });
    expect(onRefreshed).not.toHaveBeenCalled();
  });

  it("logs its error and still answers the successful room refresh", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = createMemoryRoomStore();
    const result = await handleRefresh({ ...base, store: () => store, onRefreshed: () => { throw new Error("tag"); } });
    expect(result).toEqual({ ok: true, refreshed: true, lastSyncedAt: "2026-11-29T10:00:00Z", nextRefreshAt: "2026-11-30T10:00:00Z" });
    expect(log).toHaveBeenCalledWith("Refresh side effect failed", expect.any(Error));
  });
});

describe("syncRoomsIfDueAfter", () => {
  it("schedules the sync instead of running it, and stays silent while the store is not configured", async () => {
    const tasks: (() => Promise<void>)[] = [];
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    syncRoomsIfDueAfter((task) => tasks.push(task), () => {
      throw new NotConfiguredError("x");
    });
    expect(tasks).toHaveLength(1);
    await expect(tasks[0]()).resolves.toBeUndefined();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("roomStore", () => {
  it("builds the Supabase store from the server environment (#53, #57)", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    expect(roomStore()).toHaveProperty("claimAttempt");
  });

  it("is not configured without the secret key", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(() => roomStore()).toThrow(NotConfiguredError);
  });
});

describe("handleRefresh with room classes", () => {
  it("answers a missing VÄLIS page like an incomplete list, and changes nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { RoomClassError } = await import("./classes");
    const store = createMemoryRoomStore();
    const result = await handleRefresh({
      userId: async () => "u1",
      store: () => store,
      fetchRoomList: async () => { throw new RoomClassError("The VÄLIS page could not be read"); },
      now: at,
    });
    expect(result).toEqual({ ok: false, error: "ASIO ruumide nimekiri tundub poolik, seega jäeti see kasutamata. Proovi homme uuesti." });
    expect(store.rows()).toEqual([]);
  });
});

describe("fetchRoomListFresh", () => {
  const classLink = (param: string, text: string) =>
    `<a href="/asio/kalenterit2/index.php?kt=tila&laji=${param}%7C%7C%25&guest=intranet%2Ftu&lang=est&ss_ttkal=" >${text}</a>`;
  const roomLink = (id: string, title: string, code: string) =>
    `<a href="/asio/kalenterit2/index.php?kt=tila&amp;guest=intranet%2Ftu&ctila=${id}" title="${title}"  class="l_browsing" >${code}</a>`;
  const menu = [classLink("ARV", "ARV"), classLink("V%C4LIS", "VÄLIS")].join("\n");
  const all = [menu, roomLink("1", "Arvutiklass* (35)", "A-406"), roomLink("2", "Seminariruum (25)", "A-006"), roomLink("50", "Muuseum", "KUMU")].join("\n");

  it("gives each room its class, null for a room in no class when every page was read", async () => {
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void) => { fn(); return 0; }) as never);
    const pages: Record<string, string> = {
      "laji=%25%7C%7C%25": all,
      "laji=ARV%7C": [menu, roomLink("1", "Arvutiklass* (35)", "A-406")].join("\n"),
      "laji=V%C4LIS%7C": [menu, roomLink("50", "Muuseum", "KUMU")].join("\n"),
    };
    const fetchPage = async (url: string) => Object.entries(pages).find(([key]) => url.includes(key))![1];
    const { fetchRoomListFresh } = await import("./server");
    expect(await fetchRoomListFresh(fetchPage)).toEqual([
      { id: "1", code: "A-406", capacity: 35, restricted: true, asioClass: "ARV" },
      { id: "2", code: "A-006", capacity: 25, restricted: false, asioClass: null },
      { id: "50", code: "KUMU", capacity: null, restricted: false, asioClass: "VÄLIS" },
    ]);
  });
});
