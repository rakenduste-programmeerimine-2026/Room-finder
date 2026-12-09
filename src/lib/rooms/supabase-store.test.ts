// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createSupabaseRoomStore } from "./supabase-store";

type Answer = { data: unknown; error: { message: string } | null };

/** A Supabase client that records calls and answers each with the given result. */
function fakeClient(answers: { select?: Answer; rpc?: Record<string, Answer> }) {
  const rpc = vi.fn((name: string) => {
    const answer = answers.rpc?.[name] ?? { data: null, error: null };
    return Promise.resolve(answer);
  });
  const select = vi.fn(async () => answers.select ?? { data: [], error: null });
  return { client: { from: () => ({ select }), rpc } as never, rpc, select };
}

describe("Supabase room store", () => {
  it("reads every room's synced fields in the sync's terms", async () => {
    const { client } = fakeClient({
      select: { data: [{ code: "A-046", asio_id: "17", capacity: null, restricted: true, active: true, asio_class: "ARV" }], error: null },
    });
    expect(await createSupabaseRoomStore(client).syncedRooms()).toEqual([
      { code: "A-046", asioId: "17", capacity: null, restricted: true, active: true, asioClass: "ARV" },
    ]);
  });

  it("reads the admins' class rules from room_class_rules (#69, #74)", async () => {
    const { client } = fakeClient({
      select: {
        data: [
          { asio_class: "ARV", complexity: "institute_permission", restricted: true, synced: true },
          { asio_class: "VÄLIS", complexity: null, restricted: true, synced: false },
        ],
        error: null,
      },
    });
    expect(await createSupabaseRoomStore(client).classRules()).toEqual({
      ARV: { complexity: "institute_permission", restricted: true, synced: true },
      VÄLIS: { complexity: null, restricted: true, synced: false },
    });
  });

  it("applies a plan with apply_room_sync in one call", async () => {
    const { client, rpc } = fakeClient({});
    const plan = { release: [], deactivate: [], upserts: [], counts: { added: 0, updated: 0, renamed: 0, deactivated: 0, leftOut: 0 } };
    await createSupabaseRoomStore(client).apply(plan, "2026-12-01T10:00:00Z");
    expect(rpc).toHaveBeenCalledWith("apply_room_sync", { p_plan: plan, p_synced_at: "2026-12-01T10:00:00Z" });
  });

  it("returns the sync state as UTC instants without milliseconds or offsets", async () => {
    const { client } = fakeClient({
      rpc: { get_room_sync_state: { data: { last_synced_at: "2026-12-01T10:00:00.123+00:00", last_attempt_at: null }, error: null } },
    });
    expect(await createSupabaseRoomStore(client).state()).toEqual({ lastSyncedAt: "2026-12-01T10:00:00Z", lastAttemptAt: null });
  });

  it.each([true, false])("claims an attempt with claim_room_sync_attempt (%s)", async (claimed) => {
    const { client, rpc } = fakeClient({ rpc: { claim_room_sync_attempt: { data: claimed, error: null } } });
    expect(await createSupabaseRoomStore(client).claimAttempt("2026-12-01T10:00:00Z", 86_400_000)).toBe(claimed);
    expect(rpc).toHaveBeenCalledWith("claim_room_sync_attempt", { p_now: "2026-12-01T10:00:00Z", p_min_gap_ms: 86_400_000 });
  });

  it.each([
    ["syncedRooms", { select: { data: null, error: { message: "boom" } } }],
    ["classRules", { select: { data: null, error: { message: "boom" } } }],
    ["state", { rpc: { get_room_sync_state: { data: null, error: { message: "boom" } } } }],
    ["claimAttempt", { rpc: { claim_room_sync_attempt: { data: null, error: { message: "boom" } } } }],
    ["apply", { rpc: { apply_room_sync: { data: null, error: { message: "boom" } } } }],
  ] as const)("rejects when %s fails", async (method, answers) => {
    const store = createSupabaseRoomStore(fakeClient(answers).client);
    const call = {
      syncedRooms: () => store.syncedRooms(),
      classRules: () => store.classRules(),
      state: () => store.state(),
      claimAttempt: () => store.claimAttempt("2026-12-01T10:00:00Z", 0),
      apply: () => store.apply({ release: [], deactivate: [], upserts: [], counts: { added: 0, updated: 0, renamed: 0, deactivated: 0, leftOut: 0 } }, "2026-12-01T10:00:00Z"),
    }[method];
    await expect(call()).rejects.toThrow(/boom/);
  });
});
