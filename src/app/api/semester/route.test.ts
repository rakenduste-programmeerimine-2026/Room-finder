// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const warn = vi.hoisted(() => ({ fail: false }));
// Outside a Next.js request there is no request scope; the route only marks itself per-request.
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/semester/warn-from", async (original) => {
  const real = await original<typeof import("@/lib/semester/warn-from")>();
  return { ...real, nextWarnFrom: (...args: Parameters<typeof real.nextWarnFrom>) => (warn.fail ? Promise.reject(new Error("x")) : real.nextWarnFrom(...args)) };
});
const { GET } = await import("./route");

describe("GET /api/semester", () => {
  afterEach(() => {
    vi.useRealTimers();
    warn.fail = false;
  });

  it.each([
    ["before 1 Dec in Tallinn, spring warns", "2026-11-30T21:59:59Z", "2027-01-31T22:00:00Z"],
    ["from 1 Dec in Tallinn, autumn warns", "2026-11-30T22:00:00Z", "2027-08-31T21:00:00Z"],
  ])("answers from the current time: %s", async (_name, now, expected) => {
    vi.useFakeTimers({ now: new Date(now), toFake: ["Date"] });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ nextStart: expected });
  });

  it("lets the CDN keep the answer for 5 minutes", async () => {
    expect((await GET()).headers.get("Cache-Control")).toBe("public, s-maxage=300, stale-while-revalidate=60");
  });

  it("answers 500 with a message when the date cannot be found", async () => {
    warn.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await GET();
    expect(response.status).toBe(500);
    expect((await response.json()).error).toBe("Järgmise poolaasta algust ei õnnestunud leida.");
  });
});
