// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { roomSyncContract } from "./contracts/room-sync.contract";
import { createRoomSyncAdapter } from "./room-sync";

const ran = { ok: true as const, refreshed: true, lastSyncedAt: "2026-12-02T10:00:40Z", nextRefreshAt: "2026-12-03T10:00:00Z" };
const state = { lastSyncedAt: "2026-12-02T10:00:40Z", nextRefreshAt: "2026-12-03T10:00:00Z" };

/** GET /api/rooms/sync answering `body` with `status`. */
const answering = (status: number, body: unknown) =>
  vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

roomSyncContract(() => createRoomSyncAdapter(async () => ran, answering(200, { state })));
roomSyncContract(() => createRoomSyncAdapter(async () => ran, answering(200, { state: null })));

describe("RoomSync adapter", () => {
  it("reads the state from GET /api/rooms/sync (#94)", async () => {
    const send = answering(200, { state });
    expect(await createRoomSyncAdapter(async () => ran, send).state()).toEqual(state);
    expect(send).toHaveBeenCalledWith("/api/rooms/sync");
  });

  it("says never synced and allowed now as the backend does", async () => {
    const never = { lastSyncedAt: null, nextRefreshAt: null };
    expect(await createRoomSyncAdapter(async () => ran, answering(200, { state: never })).state()).toEqual(never);
  });

  it("gives null, not known, while the backend's sync is not configured", async () => {
    expect(await createRoomSyncAdapter(async () => ran, answering(200, { state: null })).state()).toBeNull();
  });

  it("rejects with the backend's Estonian message when the state cannot be read", async () => {
    const failed = answering(500, { error: "Ruumide nimekirja uuendamise aega ei õnnestunud lugeda." });
    await expect(createRoomSyncAdapter(async () => ran, failed).state()).rejects.toThrow("Ruumide nimekirja uuendamise aega ei õnnestunud lugeda.");
  });

  it.each([
    ["an answer that is not JSON", answering(502, "<html>Bad gateway</html>")],
    ["an answer without a state", answering(200, {})],
  ])("rejects with its own message for %s", async (_name, send) => {
    await expect(createRoomSyncAdapter(async () => ran, send).state()).rejects.toThrow(
      "Ruumide nimekirja uuendamise aega ei õnnestunud laadida.",
    );
  });

  it("passes on a refresh that ran and one that was refused", async () => {
    expect(await createRoomSyncAdapter(async () => ran).refresh()).toEqual({
      refreshed: true,
      lastSyncedAt: "2026-12-02T10:00:40Z",
      nextRefreshAt: "2026-12-03T10:00:00Z",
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
