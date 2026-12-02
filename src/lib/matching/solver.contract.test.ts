/**
 * Contract test of the OR-Tools CP-SAT solver (`api/solve.py`): it must choose
 * the same pair as the enumeration oracle. It runs Python and fails, never
 * skips, when Python or OR-Tools is missing (#22). Python is found in
 * SOLVER_PYTHON, then the project's `.venv`, then `python3` on the PATH.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { createInterface } from "node:readline";
import { describe, expect, it } from "vitest";
import { buildProblem, type SolverProblem } from "./problem";
import { SOLVER_TIMEOUT_MS, bestByEnumeration, httpSolver } from "./solver";
import { random, randomInput } from "./testing/random-input";
import { hardestSemester } from "./testing/tlu-model";

function python(): string {
  if (process.env.SOLVER_PYTHON) return process.env.SOLVER_PYTHON;
  const venv = join(process.cwd(), ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  return existsSync(venv) ? venv : "python3";
}

/** Solves every problem in one Python process; OR-Tools takes about a second to import. */
function solveInPython(problems: unknown[]): { pair?: number | null; error?: string }[] {
  const output = execFileSync(python(), [join(process.cwd(), "api", "solve.py")], {
    input: JSON.stringify(problems),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(output);
}

/** Many ties: few distinct clash and fit values. */
function tiedProblem(seed: number, rooms: number, starts: number): SolverProblem {
  const r = random(seed);
  const pairRoom: number[] = [];
  const pairStart: number[] = [];
  for (let s = 0; s < starts; s += 1) {
    for (let room = 0; room < rooms; room += 1) {
      if (r.next() < 0.6) {
        pairRoom.push(room);
        pairStart.push(s);
      }
    }
  }
  return {
    roomFit: Array.from({ length: rooms }, () => r.pick([0, 100, 200])),
    roomRank: Array.from({ length: rooms }, (_, i) => i),
    startClash: Array.from({ length: starts }, () => r.int(0, 2)),
    pairRoom,
    pairStart,
  };
}

const empty: SolverProblem = { roomFit: [], roomRank: [], startClash: [], pairRoom: [], pairStart: [] };

describe("OR-Tools CP-SAT solver (api/solve.py)", () => {
  it("rejects integers beyond the safe range, which would crash CP-SAT (found by the test audit)", () => {
    const one = { roomFit: [5], roomRank: [0], startClash: [0], pairRoom: [0], pairStart: [0] };
    const answers = solveInPython([
      { ...one, startClash: [2 ** 60] },
      { ...one, roomFit: [1e20] },
      { ...one, roomFit: [-(2 ** 53)] },
      { ...one, roomFit: [2 ** 53] },
      { ...one, roomFit: [Number.MAX_SAFE_INTEGER] },
    ]);
    expect(answers).toEqual([
      { error: "startClash must be a list of integers between -9007199254740991 and 9007199254740991" },
      { error: "roomFit must be a list of integers between -9007199254740991 and 9007199254740991" },
      { error: "roomFit must be a list of integers between -9007199254740991 and 9007199254740991" },
      { error: "roomFit must be a list of integers between -9007199254740991 and 9007199254740991" },
      { pair: 0 },
    ]);
  }, 120_000);

  it("chooses the oracle's pair", () => {
    const problems: SolverProblem[] = [
      empty,
      { roomFit: [5], roomRank: [0], startClash: [0], pairRoom: [0], pairStart: [0] },
      { roomFit: [20_000, 1], roomRank: [0, 199], startClash: [20_100, 0], pairRoom: [0, 1], pairStart: [0, 1] },
      ...Array.from({ length: 30 }, (_, i) => tiedProblem(i + 1, 1 + (i % 7), 1 + ((i * 7) % 40))),
      ...Array.from({ length: 100 }, (_, i) => buildProblem(randomInput(i + 1)).problem),
      tiedProblem(999, 200, 100),
      // The hardest realistic TLÜ semesters (synthetic, testing/tlu-model.ts).
      buildProblem(hardestSemester()).problem,
      buildProblem(hardestSemester({ windows: "teaching-weekdays", attendees: null })).problem,
      buildProblem(hardestSemester({ windows: "everything", attendees: 40, autumnBreak: true })).problem,
      // Whole days: events cross midnight, near the start cap (#65).
      buildProblem(hardestSemester({ windows: "round-the-clock", attendees: 40 })).problem,
      // Problems where the clash cost decides (no clash-free start), with the spring break and the irregular grid.
      buildProblem(hardestSemester({ windows: "teaching-weekdays", attendees: null }, 7)).problem,
      buildProblem(hardestSemester({ windows: "teaching-weekdays", attendees: 40, springBreak: true })).problem,
      buildProblem(hardestSemester({ windows: "teaching-weekdays", attendees: null, grid: "irregular" })).problem,
    ];
    const answers = solveInPython(problems);
    answers.forEach((answer, i) => expect(answer, `problem ${i}`).toEqual({ pair: bestByEnumeration(problems[i]) }));
  }, 120_000);

  it("rejects malformed problems with a message", () => {
    const answers = solveInPython([
      { ...empty, roomFit: [1.5] },
      { ...empty, roomFit: [1], roomRank: [] },
      { ...empty, pairRoom: [true], pairStart: [0] },
      { roomFit: [1], roomRank: [0], startClash: [0], pairRoom: [1], pairStart: [0] },
      { ...empty, pairRoom: Array(100_001).fill(0), pairStart: Array(100_001).fill(0) },
      null,
    ]);
    expect(answers.map((a) => a.error)).toEqual([
      "roomFit must be a list of integers",
      "roomRank must have 1 items",
      "pairRoom must be a list of integers",
      "a pair refers to a missing room or start",
      "at most 100000 pairs",
      "roomFit must be a list of integers",
    ]);
  }, 120_000);
});

/** Serves the Vercel handler on a free local port, with SOLVER_SECRET set or unset. */
async function withHandler(secret: string | undefined, check: (url: string) => Promise<void>, prelude = "") {
  const serve =
    "import sys; sys.path.insert(0, 'api'); from http.server import HTTPServer; import solve;" +
    prelude +
    "s = HTTPServer(('127.0.0.1', 0), solve.handler); print(s.server_port, flush=True); s.serve_forever()";
  const env = { ...process.env };
  if (secret === undefined) delete env.SOLVER_SECRET;
  else env.SOLVER_SECRET = secret;
  const child = spawn(python(), ["-c", serve], { cwd: process.cwd(), env });
  try {
    const port = await new Promise<string>((resolve, reject) => {
      createInterface({ input: child.stdout }).once("line", resolve);
      child.once("exit", (code) => reject(new Error(`the handler exited with ${code}`)));
    });
    await check(`http://127.0.0.1:${port}`);
  } finally {
    child.kill();
  }
}

describe("the HTTP handler of api/solve.py", () => {
  const problem: SolverProblem = { roomFit: [200, 100], roomRank: [0, 1], startClash: [3, 0], pairRoom: [0, 1, 0], pairStart: [0, 1, 1] };

  it("answers with the right secret and refuses a wrong or missing one", async () => {
    await withHandler("s3cret", async (url) => {
      expect(await httpSolver({ url, secret: "s3cret" }).solve(problem)).toBe(2);
      await expect(httpSolver({ url, secret: "wrong" }).solve(problem)).rejects.toThrow(/HTTP 401/);
      await expect(httpSolver({ url, secret: "" }).solve(problem)).rejects.toThrow(/HTTP 401/);
    });
  }, 60_000);

  it("refuses every call while SOLVER_SECRET is unset", async () => {
    await withHandler(undefined, async (url) => {
      await expect(httpSolver({ url, secret: "" }).solve(problem)).rejects.toThrow(/HTTP 401/);
    });
  }, 60_000);

  it("rejects a malformed problem with 400", async () => {
    await withHandler("s3cret", async (url) => {
      await expect(httpSolver({ url, secret: "s3cret" }).solve({ ...problem, roomFit: [] })).rejects.toThrow(/HTTP 400.*roomRank/);
    });
  }, 60_000);
});

describe("api/solve.py at its boundaries (found by the test audit)", () => {
  const problem: SolverProblem = { roomFit: [200, 100], roomRank: [0, 1], startClash: [3, 0], pairRoom: [0, 1, 0], pairStart: [0, 1, 1] };
  /**
   * The status for a declared Content-Length, sending no body: the handler
   * answers before reading, and a real oversized body would be cut off (on
   * Vercel the platform's own 4.5 MB limit applies first).
   */
  const statusForLength = (url: string, length: number | string) =>
    new Promise<number>((resolve, reject) => {
      const request = httpRequest(url, {
        method: "POST",
        headers: { Authorization: "Bearer test-only", "Content-Length": String(length) },
      });
      request.on("response", (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
        request.destroy();
      });
      request.on("error", reject);
      request.flushHeaders();
    });
  const post = (url: string, body: string) =>
    fetch(url, { method: "POST", body, headers: { Authorization: "Bearer test-only" } });

  it("accepts exactly the pair cap and rejects negative or out-of-range indices", () => {
    const answers = solveInPython([
      // 100 000 distinct pairs, one per start; the earliest wins.
      { roomFit: [1], roomRank: [0], startClash: Array(100_000).fill(0), pairRoom: Array(100_000).fill(0), pairStart: [...Array(100_000).keys()] },
      { roomFit: [1], roomRank: [0], startClash: [0], pairRoom: [-1], pairStart: [0] },
      { roomFit: [1], roomRank: [0], startClash: [0], pairRoom: [0], pairStart: [1] },
    ]);
    expect(answers).toEqual([
      { pair: 0 },
      { error: "a pair refers to a missing room or start" },
      { error: "a pair refers to a missing room or start" },
    ]);
  }, 120_000);

  it("answers 503 when CP-SAT proves no optimum in time", async () => {
    // A test-only secret; CP-SAT is made to give up, so the path is deterministic.
    const giveUp = "solve.cp_model.CpSolver.solve = lambda self, model: solve.cp_model.UNKNOWN;";
    await withHandler(
      "test-only",
      async (url) => {
        await expect(httpSolver({ url, secret: "test-only" }).solve(problem)).rejects.toThrow(/HTTP 503/);
      },
      giveUp,
    );
  }, 60_000);

  it("rejects a body that is not JSON, missing or too large", async () => {
    await withHandler("test-only", async (url) => {
      expect((await post(url, "not json")).status).toBe(400);
      expect((await post(url, "")).status).toBe(400);
      expect(await statusForLength(url, 4_500_001)).toBe(413);
      expect(await statusForLength(url, "lots")).toBe(400);
      expect((await post(url, JSON.stringify(problem))).status).toBe(200);
    });
  }, 60_000);

  it("lets Python give up before TypeScript stops waiting", () => {
    const source = readFileSync(join(process.cwd(), "api", "solve.py"), "utf8");
    const limitSeconds = Number(/^TIME_LIMIT_SECONDS = ([\d.]+)$/m.exec(source)![1]);
    // At least 2 s of margin for the cold start and the minimum 0.01 s of each of the four tiers.
    expect(SOLVER_TIMEOUT_MS).toBeGreaterThanOrEqual(limitSeconds * 1000 + 2000);
  });
});
