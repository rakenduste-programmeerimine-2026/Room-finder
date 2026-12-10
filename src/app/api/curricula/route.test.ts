// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { user: "u1" as string | null };
const asio = { groups: vi.fn() };
const table = { answer: { data: [] as unknown[] | null, error: null as unknown }, throws: null as Error | null };
// Outside a Next.js request there is no request scope; the route only marks itself per-request.
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: session.user ? { claims: { sub: session.user } } : null }) },
    from: (name: string) => ({
      select: async () => {
        if (table.throws) throw table.throws;
        return name === "curriculum_institutes" ? table.answer : { data: null, error: new Error(name) };
      },
    }),
  }),
}));
vi.mock("@/lib/asio/catalogue-server", () => ({ catalogueGroups: () => asio.groups() }));
const { GET } = await import("./route");

describe("GET /api/curricula", () => {
  beforeEach(() => {
    session.user = "u1";
    table.answer = { data: [], error: null };
    table.throws = null;
    asio.groups.mockResolvedValue([
      { code: "DEMOB_alfa-1", name: "Demo (Alfa) 1. õ.-a.", programmeCode: "DEMOB", programme: "Demo", specialisation: "Alfa", degreeLevel: "Magistriõpe" },
      { code: "A-DEMO", name: "A-DEMO", programmeCode: "A-DEMO", programme: "A-DEMO", degreeLevel: "Magistriõpe" },
    ]);
  });

  it("answers the groups in the port's terms, with TLÜ, 'Peamaja' and 'teadmata' for what ASIO does not give, never cached in the browser (#120)", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await response.json()).groups).toEqual([
      {
        asioId: "DEMOB_alfa-1", name: "Demo (Alfa) 1. õ.-a.", programmeCode: "DEMOB", university: "TLÜ", building: "Peamaja",
        institute: "teadmata", degreeLevel: "Magistriõpe", programme: "Demo", specialisation: "Alfa", courses: [],
      },
      {
        asioId: "A-DEMO", name: "A-DEMO", programmeCode: "A-DEMO", university: "TLÜ", building: "Peamaja",
        institute: "teadmata", degreeLevel: "Magistriõpe", programme: "A-DEMO", courses: [],
      },
    ]);
  });

  it("gives each group the university and institute of its programme code or that code's base (#118), and their building (#120)", async () => {
    table.answer = {
      data: [
        { code: "DEMOB", university: "TLÜ", institute: "Digitehnoloogiate instituut" },
        { code: "A", university: "Tallinna Ülikooli kolledž", institute: "Haapsalu kolledž" },
      ],
      error: null,
    };
    const groups = (await (await GET()).json()).groups;
    expect(groups.map((g: { university: string; institute: string; building: string }) => [g.university, g.institute, g.building]))
      .toEqual([
        ["TLÜ", "Digitehnoloogiate instituut", "Peamaja"],
        ["Tallinna Ülikooli kolledž", "Haapsalu kolledž", "Haapsalu kolledž"],
      ]);
  });

  it("still answers, with 'teadmata', when the institutes cannot be read", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    table.answer = { data: null, error: new Error("permission denied") };
    const response = await GET();
    expect(response.status).toBe(200);
    expect((await response.json()).groups.every((g: { institute: string }) => g.institute === "teadmata")).toBe(true);
    expect(log).toHaveBeenCalled();
  });

  it("still answers when reading the institutes throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    table.throws = new Error("network down");
    expect((await GET()).status).toBe(200);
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
