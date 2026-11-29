// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { AsioRoom } from "@/lib/asio/types";
import { createMemoryRoomStore } from "./memory-store";
import { NotConfiguredError, handleRefresh, roomStore, syncRoomsIfDueAfter } from "./server";

const list: AsioRoom[] = [{ id: "1", code: "DEMO-1", capacity: 30, restricted: false }];
const at = () => "2026-11-29T10:00:00Z";

describe("handleRefresh", () => {
  it("refreshes for a user with a session", async () => {
    const store = createMemoryRoomStore();
    expect(await handleRefresh({ userId: async () => "u1", store: () => store, fetchRoomList: async () => list, now: at })).toEqual({
      ok: true,
      refreshed: true,
      lastSyncedAt: "2026-11-29T10:00:00Z",
      nextRefreshAt: null,
    });
  });

  it.each([
    ["no session", { userId: async () => null }, "Seanss puudub. Laadi leht uuesti."],
    ["no store yet (#53)", { store: roomStore }, "Ruumide nimekirja uuendamine ei ole veel seadistatud."],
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
    const store = createMemoryRoomStore(Array.from({ length: 4 }, (_, i) => ({ code: `DEMO-${i}`, asioId: String(i), capacity: 30, restricted: false, active: true })));
    const result = await handleRefresh({ userId: async () => "u1", store: () => store, fetchRoomList: async () => list, now: at });
    expect(result).toEqual({ ok: false, error: "ASIO ruumide nimekiri tundub poolik, seega jäeti see kasutamata. Proovi homme uuesti." });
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
