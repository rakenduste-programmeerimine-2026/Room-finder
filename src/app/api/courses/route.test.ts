// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { user: "u1" as string | null };
const search = vi.fn();
// Outside a Next.js request there is no request scope; the route only marks itself per-request.
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: session.user ? { claims: { sub: session.user } } : null }) } }),
}));
vi.mock("@/lib/asio/catalogue-server", () => ({ searchCourses: (key: string) => search(key) }));
const { GET } = await import("./route");

const get = (q?: string) => GET(new Request(`http://localhost/api/courses${q === undefined ? "" : `?q=${encodeURIComponent(q)}`}`));

describe("GET /api/courses", () => {
  beforeEach(() => {
    session.user = "u1";
    search.mockReset().mockResolvedValue([{ code: "DEM6001.DT", name: "Demo programmeerimine" }]);
  });

  it("searches ASIO with the normalised, lower-case query", async () => {
    const response = await get("  Demo   PROGRAMMEERIMINE ");
    expect(await response.json()).toEqual({ courses: [{ code: "DEM6001.DT", name: "Demo programmeerimine" }] });
    expect(search).toHaveBeenCalledWith("demo programmeerimine");
  });

  it.each([undefined, "", "ab"])("answers %j with no courses, without asking ASIO", async (q) => {
    expect(await (await get(q)).json()).toEqual({ courses: [] });
    expect(search).not.toHaveBeenCalled();
  });

  it.each([
    ["x".repeat(65), "Otsing on liiga pikk (kuni 64 märki)."],
    ["Łódź", "Otsingus on märk, mida ASIO ei toeta."],
  ])("refuses %j with 400", async (q, error) => {
    const response = await get(q);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(search).not.toHaveBeenCalled();
  });

  it("refuses a caller without a session", async () => {
    session.user = null;
    expect((await get("demo")).status).toBe(401);
  });

  it("answers 502 when ASIO's search fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    search.mockRejectedValue(new Error("down"));
    expect((await get("demo")).status).toBe(502);
  });
});
