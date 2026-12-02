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

  it("uses the real rooms, event types, room groups, semester, curriculum catalogue and CSV check when Supabase is configured, and stubs for the rest", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const { createBackend } = await import("./backend");
    const { createStubBackend } = await import("./stubs");
    const [real, stub] = [createBackend(), createStubBackend()];
    for (const port of ["rooms", "eventTypes", "roomGroups", "semester", "curricula", "csvFiles"] as const) expect(real[port], port).not.toEqual(stub[port]);
    expect(Object.keys(real).sort()).toEqual(Object.keys(stub).sort());
  });
});
