// @vitest-environment node
import { describe, expect, it } from "vitest";
import { serviceClient, solverFromEnv } from "./config";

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
  it("says the server-only client is not there yet (PLACEHOLDER #57)", () => {
    expect(() => serviceClient()).toThrow(expect.objectContaining({ code: "not_configured" }));
  });
});
