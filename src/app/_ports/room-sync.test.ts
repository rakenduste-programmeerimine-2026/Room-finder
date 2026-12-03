// @vitest-environment node
import { describe, expect, it } from "vitest";
import { roomSyncContract } from "./contracts/room-sync.contract";
import { createRoomSyncAdapter } from "./room-sync";

const ran = { ok: true as const, refreshed: true, lastSyncedAt: "2026-12-02T10:00:00Z", nextRefreshAt: null };

roomSyncContract(() => createRoomSyncAdapter(async () => ran));

describe("RoomSync adapter", () => {
  it("cannot read the state yet (PLACEHOLDER(#94))", async () => {
    expect(await createRoomSyncAdapter(async () => ran).state()).toBeNull();
  });

  it("passes on a refresh that ran and one that was refused", async () => {
    expect(await createRoomSyncAdapter(async () => ran).refresh()).toEqual({
      refreshed: true,
      lastSyncedAt: "2026-12-02T10:00:00Z",
      nextRefreshAt: null,
    });
    const refused = { ok: true as const, refreshed: false, lastSyncedAt: "2026-12-01T10:00:00Z", nextRefreshAt: "2026-12-02T10:00:00Z" };
    expect(await createRoomSyncAdapter(async () => refused).refresh()).toEqual({
      refreshed: false,
      lastSyncedAt: "2026-12-01T10:00:00Z",
      nextRefreshAt: "2026-12-02T10:00:00Z",
    });
  });

  it("rejects with the backend's Estonian message", async () => {
    const failed = async () => ({ ok: false as const, error: "Ruumide nimekirja uuendamine ei ole veel seadistatud." });
    await expect(createRoomSyncAdapter(failed).refresh()).rejects.toThrow("Ruumide nimekirja uuendamine ei ole veel seadistatud.");
  });
});
