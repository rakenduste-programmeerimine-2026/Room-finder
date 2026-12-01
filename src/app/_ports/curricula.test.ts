// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { curriculaContract } from "./contracts/curricula.contract";
import { createCurriculaAdapter } from "./curricula";

// Outside a Next.js request there is no request scope; the route only marks itself per-request.
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "u1" } } }) } }),
}));
vi.mock("@/lib/asio/catalogue-server", () => ({
  catalogueGroups: async () => [
    { code: "DEMOB-1", name: "Demo 1. õ.-a.", programmeCode: "DEMOB", programme: "Demo", degreeLevel: "Bakalaureuse ja integr.õpe" },
    { code: "DEMOB_alfa-1", name: "Demo (Alfa) 1. õ.-a.", programmeCode: "DEMOB", programme: "Demo", specialisation: "Alfa", degreeLevel: "Magistriõpe" },
  ],
  searchCourses: async (key: string) => (key.includes("programmeerimine") ? [{ code: "DEM6001.DT", name: "Demo programmeerimine" }] : []),
}));
const curricula = await import("@/app/api/curricula/route");
const courses = await import("@/app/api/courses/route");

/** Sends the request to the real route handlers instead of the network. */
const toRoutes: typeof fetch = async (url) => {
  const request = new Request(`http://localhost${String(url)}`);
  return new URL(request.url).pathname === "/api/curricula" ? curricula.GET() : courses.GET(request);
};
const fakeClient = (session: boolean) => {
  const auth = {
    getClaims: vi.fn(async () => ({ data: session ? { claims: { sub: "u1" } } : null })),
    signInAnonymously: vi.fn(async () => ({ data: { user: { id: "u2" } }, error: null })),
  };
  return { client: () => ({ auth }) as never, auth };
};

curriculaContract(() => createCurriculaAdapter(fakeClient(true).client, toRoutes));

describe("Curricula adapter", () => {
  it("reads the catalogue through the route, signing the browser in first", async () => {
    const { client, auth } = fakeClient(false);
    const groups = await createCurriculaAdapter(client, toRoutes).list();
    expect(auth.signInAnonymously).toHaveBeenCalledOnce();
    expect(groups.map((g) => g.asioId)).toEqual(["DEMOB-1", "DEMOB_alfa-1"]);
  });

  it("searches courses through the route, and not at all below 3 characters", async () => {
    const send = vi.fn(toRoutes);
    const adapter = createCurriculaAdapter(fakeClient(true).client, send);
    expect(await adapter.searchCourses("Programmeerimine")).toEqual([{ code: "DEM6001.DT", name: "Demo programmeerimine" }]);
    expect(await adapter.searchCourses(" ab ")).toEqual([]);
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith("/api/courses?q=Programmeerimine");
  });

  it("rejects with the route's Estonian message", async () => {
    const send: typeof fetch = async () => Response.json({ error: "Õppekavade nimekirja ei saanud ASIO-st lugeda. Proovi hiljem uuesti." }, { status: 502 });
    await expect(createCurriculaAdapter(fakeClient(true).client, send).list()).rejects.toThrow("ASIO-st lugeda");
  });

  it("rejects with a general message when the answer is not JSON", async () => {
    const send: typeof fetch = async () => new Response("<html>", { status: 502 });
    await expect(createCurriculaAdapter(fakeClient(true).client, send).searchCourses("demo")).rejects.toThrow("Ainete otsing ebaõnnestus.");
  });
});
