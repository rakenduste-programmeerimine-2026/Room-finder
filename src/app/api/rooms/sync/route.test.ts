// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SyncStateResult } from "@/lib/rooms/server";

const answer = vi.hoisted(() => ({ result: null as unknown }));
// Outside a Next.js request there is no request scope; the route only marks itself per-request.
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/rooms/server", () => ({ handleSyncState: async () => answer.result }));
const { GET } = await import("./route");

describe("GET /api/rooms/sync", () => {
  afterEach(() => {
    answer.result = null;
  });

  it.each<[string, SyncStateResult]>([
    ["the state", { ok: true, state: { lastSyncedAt: "2026-11-29T10:00:40Z", nextRefreshAt: "2026-11-30T10:00:00Z" } }],
    ["never synced, allowed now", { ok: true, state: { lastSyncedAt: null, nextRefreshAt: null } }],
    ["not known while the sync is not configured", { ok: true, state: null }],
  ])("answers 200 with %s", async (_name, result) => {
    answer.result = result;
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: result.ok ? result.state : undefined });
  });

  it("is never cached, since anyone's refresh changes it", async () => {
    answer.result = { ok: true, state: null };
    expect((await GET()).headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers 500 with the Estonian message when the state cannot be read", async () => {
    answer.result = { ok: false, error: "Ruumide nimekirja uuendamise aega ei õnnestunud lugeda." };
    const response = await GET();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Ruumide nimekirja uuendamise aega ei õnnestunud lugeda." });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
