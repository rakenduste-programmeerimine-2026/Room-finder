// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

// "server-only" throws outside a React Server environment; Vitest is neither.
vi.mock("server-only", () => ({}));
const { serviceClient, solverFromEnv } = await import("./config");

describe("solverFromEnv", () => {
  it.each([
    [{}],
    [{ SOLVER_URL: "https://example.test/api/solve" }],
    [{ SOLVER_SECRET: "test-only" }],
    [{ SOLVER_URL: "", SOLVER_SECRET: "test-only" }],
  ])("refuses to run without both settings (%o)", (env) => {
    expect(() => solverFromEnv(env)).toThrow(expect.objectContaining({ code: "not_configured" }));
  });

  it("builds the HTTP solver when both are set", () => {
    expect(solverFromEnv({ SOLVER_URL: "https://example.test/api/solve", SOLVER_SECRET: "test-only" })).toHaveProperty("solve");
  });
});

describe("serviceClient", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["no secret key", ""],
    ["the publishable key instead", "sb_publishable_test"],
  ])("is not configured with %s (the run route answers 503)", (_, key) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_SECRET_KEY", key);
    expect(() => serviceClient()).toThrow(expect.objectContaining({ code: "not_configured" }));
  });

  it("builds the admin client from the server environment (#57)", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    expect(serviceClient()).toHaveProperty("from");
  });
});
