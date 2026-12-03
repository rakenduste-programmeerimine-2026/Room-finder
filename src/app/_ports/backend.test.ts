// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

describe("createBackend", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("stays on the stubs without Supabase settings", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    const { createBackend } = await import("./backend");
    const { createStubBackend } = await import("./stubs");
    expect(Object.keys(createBackend())).toEqual(Object.keys(createStubBackend()));
    expect(await createBackend().rooms.list()).toEqual(await createStubBackend().rooms.list());
  });

  it("uses the real rooms, event types, room groups, semester, curriculum catalogue, CSV check and searches when Supabase is configured, and stubs for the rest", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const { createBackend } = await import("./backend");
    const { createStubBackend } = await import("./stubs");
    const [real, stub] = [createBackend(), createStubBackend()];
    for (const port of ["rooms", "eventTypes", "roomGroups", "semester", "curricula", "csvFiles", "searches"] as const) expect(real[port], port).not.toEqual(stub[port]);
    expect(Object.keys(real).sort()).toEqual(Object.keys(stub).sort());
  });

  // Bug (#23): the UI ran every search on the stub, which knows only the seed's DEMO rooms,
  // so a real room such as M-439 always gave "no result" without reaching the server.
  it("runs searches through the real Searches adapter when Supabase is configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const real = { start: vi.fn(), status: vi.fn() };
    vi.doMock("./searches", () => ({ createSearchesAdapter: () => real }));
    const { createBackend } = await import("./backend");
    expect(createBackend().searches).toBe(real);
    vi.doUnmock("./searches");
  });
});
