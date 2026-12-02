// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

// "server-only" throws outside a React Server environment; Vitest is neither.
vi.mock("server-only", () => ({}));
const { SOLVE_END_MS, serviceClient, solverFromEnv, solverUntil } = await import("./config");
const { SOLVER_TIMEOUT_MS } = await import("@/lib/matching/solver");
const { errorMessage } = await import("./messages");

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

  describe("on Vercel (#45)", () => {
    afterEach(() => vi.unstubAllGlobals());
    const problem = { roomFit: [1], roomRank: [0], startClash: [0], pairRoom: [0], pairStart: [0] };
    /** The URL and headers of the one solver call. */
    const call = async (env: Record<string, string | undefined>) => {
      const fetch = vi.fn(async () => new Response(JSON.stringify({ pair: 0 }), { status: 200 }));
      vi.stubGlobal("fetch", fetch);
      await solverFromEnv(env).solve(problem);
      const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
      return { url, headers: init.headers as Record<string, string> };
    };

    it("calls the same deployment's /api/solve when SOLVER_URL is unset", async () => {
      const { url } = await call({ VERCEL_URL: "room-finder-abc.vercel.app", SOLVER_SECRET: "test-only" });
      expect(url).toBe("https://room-finder-abc.vercel.app/api/solve");
    });

    it.each([["SOLVER_URL wins over VERCEL_URL", "https://example.test/api/solve"], ["an empty SOLVER_URL falls back", ""]])(
      "%s",
      async (_name, solverUrl) => {
        const { url } = await call({ SOLVER_URL: solverUrl, VERCEL_URL: "room-finder-abc.vercel.app", SOLVER_SECRET: "test-only" });
        expect(url).toBe(solverUrl || "https://room-finder-abc.vercel.app/api/solve");
      },
    );

    it("sends the secret, and the protection bypass only when it is set", async () => {
      const env = { VERCEL_URL: "room-finder-abc.vercel.app", SOLVER_SECRET: "test-only" };
      const plain = await call(env);
      expect(plain.headers).toMatchObject({ authorization: "Bearer test-only" });
      expect(plain.headers).not.toHaveProperty("x-vercel-protection-bypass");
      expect((await call({ ...env, VERCEL_AUTOMATION_BYPASS_SECRET: "" })).headers).not.toHaveProperty("x-vercel-protection-bypass");
      expect((await call({ ...env, VERCEL_AUTOMATION_BYPASS_SECRET: "bypass-test" })).headers).toMatchObject({
        authorization: "Bearer test-only",
        "x-vercel-protection-bypass": "bypass-test",
      });
    });

    it("still refuses to run without SOLVER_SECRET", () => {
      expect(() => solverFromEnv({ VERCEL_URL: "room-finder-abc.vercel.app" })).toThrow(expect.objectContaining({ code: "not_configured" }));
    });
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

describe("solverUntil (the 300 s maxDuration also covers solver calls)", () => {
  const started = 1_000_000;
  const problem = {} as Parameters<ReturnType<typeof solverFromEnv>["solve"]>[0];
  const setup = (elapsed: number, answer: () => Promise<number> = async () => 0) => {
    const timeouts: number[] = [];
    const solver = solverUntil(started, (timeoutMs) => { timeouts.push(timeoutMs); return { solve: answer }; }, { now: () => started + elapsed });
    return { solver, timeouts };
  };

  it("gives the solver its usual timeout while plenty of time is left", async () => {
    const { solver, timeouts } = setup(0);
    await expect(solver.solve(problem)).resolves.toBe(0);
    expect(timeouts).toEqual([SOLVER_TIMEOUT_MS]);
  });

  it.each([
    ["15 s before the end: the full timeout", SOLVE_END_MS - SOLVER_TIMEOUT_MS, SOLVER_TIMEOUT_MS],
    ["14 s before the end: only what is left", SOLVE_END_MS - 14_000, 14_000],
    ["1 ms before the end", SOLVE_END_MS - 1, 1],
  ])("%s", async (_name, elapsed, timeout) => {
    const { solver, timeouts } = setup(elapsed);
    await solver.solve(problem);
    expect(timeouts).toEqual([timeout]);
  });

  it.each([["at the end", SOLVE_END_MS], ["1 ms after the end", SOLVE_END_MS + 1]])(
    "refuses to call the solver %s, with the out-of-time message",
    async (_name, elapsed) => {
      const { solver, timeouts } = setup(elapsed);
      const error = await solver.solve(problem).catch((e: unknown) => e);
      expect(error).toEqual(expect.objectContaining({ code: "deadline" }));
      expect(timeouts).toEqual([]);
      expect(errorMessage(error)).toBe("Otsingu aeg sai otsa. Vali vähem päevi, ruume või õppekavu ja proovi uuesti.");
    },
  );

  it("reports a solver cut off by the end as out of time, and other solver errors as they are", async () => {
    let now = started + SOLVE_END_MS - 5_000;
    const late = solverUntil(started, () => ({ solve: async () => { now += 5_000; throw new Error("aborted"); } }), { now: () => now });
    await expect(late.solve(problem)).rejects.toEqual(expect.objectContaining({ code: "deadline" }));
    const { solver } = setup(0, async () => { throw new Error("boom"); });
    await expect(solver.solve(problem)).rejects.toThrow("boom");
  });
});
