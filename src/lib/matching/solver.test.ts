import { describe, expect, it, vi } from "vitest";
import type { SolverProblem } from "./problem";
import { bestByEnumeration, httpSolver } from "./solver";

const problem: SolverProblem = { roomFit: [200, 100], roomRank: [0, 1], startClash: [3, 0], pairRoom: [0, 1, 0], pairStart: [0, 1, 1] };

describe("bestByEnumeration", () => {
  it("minimises clash, then maximises fit, then the earliest start, then rank", () => {
    expect(bestByEnumeration(problem)).toBe(2);
    expect(bestByEnumeration({ ...problem, startClash: [0, 0] })).toBe(0);
    expect(bestByEnumeration({ roomFit: [100, 100], roomRank: [3, 1], startClash: [0], pairRoom: [0, 1], pairStart: [0, 0] })).toBe(1);
  });

  it("answers null without pairs", () => {
    expect(bestByEnumeration({ roomFit: [], roomRank: [], startClash: [], pairRoom: [], pairStart: [] })).toBeNull();
  });
});

describe("httpSolver", () => {
  const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it("posts the problem with the secret and returns the chosen pair", async () => {
    const fetch = reply(200, { pair: 2 });
    expect(await httpSolver({ url: "https://x/api/solve", secret: "s3cret", fetch }).solve(problem)).toBe(2);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://x/api/solve");
    expect(init.headers).toMatchObject({ authorization: "Bearer s3cret" });
    expect(JSON.parse(init.body as string)).toEqual(problem);
    expect(init.headers).not.toHaveProperty("x-vercel-protection-bypass");
  });

  it("sends the Vercel protection bypass when given (#45)", async () => {
    const fetch = reply(200, { pair: 2 });
    await httpSolver({ url: "https://x/api/solve", secret: "s3cret", protectionBypass: "bypass", fetch }).solve(problem);
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ authorization: "Bearer s3cret", "x-vercel-protection-bypass": "bypass" });
  });

  it.each([
    ["an HTTP error", reply(503, { error: "no proven optimum" }), /HTTP 503.*no proven optimum/],
    ["a body without a pair", reply(200, { nope: 1 }), /HTTP 200/],
    ["a body that is not JSON", vi.fn(async () => new Response("<html>", { status: 502 })), /HTTP 502/],
    ["a network failure", vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))), /did not answer: ECONNREFUSED/],
  ])("fails the search on %s", async (_name, fetch, message) => {
    await expect(httpSolver({ url: "https://x", secret: "s", fetch }).solve(problem)).rejects.toMatchObject({
      code: "solver_failed",
      message: expect.stringMatching(message),
    });
  });

  it("gives up after the timeout", async () => {
    const hang = vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason))));
    await expect(httpSolver({ url: "https://x", secret: "s", fetch: hang, timeoutMs: 10 }).solve(problem)).rejects.toMatchObject({ code: "solver_failed" });
  });
});
