// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { csvFilesContract } from "./contracts/csv-files.contract";
import { CSV_CHECK_URL, createCsvFilesAdapter } from "./csv-files";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: "u1" } } }) } }),
}));
const { POST } = await import("@/app/api/csv/check/route");

const fakeClient = (session: boolean) => {
  const auth = {
    getClaims: vi.fn(async () => ({ data: session ? { claims: { sub: "u1" } } : null })),
    signInAnonymously: vi.fn(async () => ({ data: { user: { id: "u2" } }, error: null })),
  };
  return { client: () => ({ auth }) as never, auth };
};

/** Sends the request to the real route handler instead of the network. */
const toRoute: typeof fetch = async (url, init) => POST(new Request(`http://localhost${String(url)}`, init));

const file = (text: string) => new File([text], "ajad.csv", { type: "text/csv" });

csvFilesContract(() => createCsvFilesAdapter(fakeClient(true).client, toRoute));

describe("CsvFiles adapter", () => {
  it("posts the file to the check route and returns its answer", async () => {
    const send = vi.fn(toRoute);
    const answer = await createCsvFilesAdapter(fakeClient(true).client, send).check(
      file("date,start,end\n2026-12-01,08:00:00Z,10:00:00Z\n"),
    );
    expect(send).toHaveBeenCalledWith(CSV_CHECK_URL, expect.objectContaining({ method: "POST" }));
    expect(answer).toMatchObject({ ok: true, rows: 1 });
  });

  it("signs the browser in anonymously before the first check", async () => {
    const { client, auth } = fakeClient(false);
    await createCsvFilesAdapter(client, toRoute).check(file("date,start,end\n2026-12-01,08:00Z,10:00Z\n"));
    expect(auth.signInAnonymously).toHaveBeenCalledOnce();
  });

  it("rejects with the route's Estonian message when the file could not be checked", async () => {
    const send: typeof fetch = async () => Response.json({ error: "Seanss puudub. Laadi leht uuesti." }, { status: 401 });
    await expect(createCsvFilesAdapter(fakeClient(true).client, send).check(file("x"))).rejects.toThrow(
      "Seanss puudub. Laadi leht uuesti.",
    );
  });

  it("rejects with a general message when the answer is not JSON", async () => {
    const send: typeof fetch = async () => new Response("<html>", { status: 502 });
    await expect(createCsvFilesAdapter(fakeClient(true).client, send).check(file("x"))).rejects.toThrow(
      "CSV-faili kontrollimine ebaõnnestus.",
    );
  });
});
