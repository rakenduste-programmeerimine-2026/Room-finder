// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { user: "u1" as string | null };
const asio = { groups: vi.fn() };
// Outside a Next.js request there is no request scope; the route only marks itself per-request.
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: session.user ? { claims: { sub: session.user } } : null }) } }),
}));
vi.mock("@/lib/asio/catalogue-server", () => ({ catalogueGroups: () => asio.groups() }));
const { GET } = await import("./route");

describe("GET /api/curricula", () => {
  beforeEach(() => {
    session.user = "u1";
    asio.groups.mockResolvedValue([
      { code: "DEMOB_alfa-1", name: "Demo (Alfa) 1. õ.-a.", programmeCode: "DEMOB", programme: "Demo", specialisation: "Alfa", degreeLevel: "Magistriõpe" },
      { code: "A-DEMO", name: "A-DEMO", programmeCode: "A-DEMO", programme: "A-DEMO", degreeLevel: "Magistriõpe" },
    ]);
  });

  it("answers the groups in the port's terms, with TLÜ and 'teadmata' for what ASIO does not give", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect((await response.json()).groups).toEqual([
      {
        asioId: "DEMOB_alfa-1", name: "Demo (Alfa) 1. õ.-a.", programmeCode: "DEMOB", university: "TLÜ", building: "teadmata",
        institute: "teadmata", degreeLevel: "Magistriõpe", programme: "Demo", specialisation: "Alfa", courses: [],
      },
      {
        asioId: "A-DEMO", name: "A-DEMO", programmeCode: "A-DEMO", university: "TLÜ", building: "teadmata",
        institute: "teadmata", degreeLevel: "Magistriõpe", programme: "A-DEMO", courses: [],
      },
    ]);
  });

  it("refuses a caller without a session, without asking ASIO", async () => {
    session.user = null;
    expect((await GET()).status).toBe(401);
    expect(asio.groups).not.toHaveBeenCalled();
  });

  it("answers 502 with an Estonian message when ASIO cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    asio.groups.mockRejectedValue(new Error("ASIO answered 503"));
    const response = await GET();
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/ASIO-st lugeda/);
  });
});
