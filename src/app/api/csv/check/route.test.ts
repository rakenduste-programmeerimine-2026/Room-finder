// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { user: "u1" as string | null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: session.user ? { claims: { sub: session.user } } : null }) },
  }),
}));

const { POST } = await import("./route");

const MB = 1_048_576;
const upload = (...files: (Blob | string)[]) => {
  const form = new FormData();
  for (const file of files) form.append("file", typeof file === "string" ? file : new File([file], "ajad.csv"));
  return new Request("http://localhost/api/csv/check", { method: "POST", body: form });
};

describe("POST /api/csv/check", () => {
  beforeEach(() => {
    session.user = "u1";
  });

  it("answers a valid file with its csv period", async () => {
    const response = await POST(upload(new Blob(["date,start,end\n2026-12-01,08:00:00Z,10:00:00Z\n"])));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, rows: 1, timeWindows: [{ source: "csv" }] });
  });

  it("answers a bad file with row errors and status 200", async () => {
    const response = await POST(upload(new Blob(["date,start,end\n2026-12-01,10:00Z,08:00Z\n"])));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: false, errors: [{ row: 2, message: "lõpp on enne algust" }] });
  });

  it("decodes a Windows-1257 file", async () => {
    const bytes = new Uint8Array([...Buffer.from("kuup"), 0xe4, ...Buffer.from("ev;algus;l"), 0xf5, ...Buffer.from("pp\n2026-12-01;08:00Z;10:00Z")]);
    expect(await (await POST(upload(new Blob([bytes])))).json()).toMatchObject({ ok: true, rows: 1 });
  });

  it("refuses a caller without a session", async () => {
    session.user = null;
    const response = await POST(upload(new Blob(["date,start,end\n"])));
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/Seanss puudub/);
  });

  it.each([
    ["no file", () => new Request("http://localhost/api/csv/check", { method: "POST", body: new FormData() })],
    ["a text field instead of a file", () => upload("date,start,end")],
    ["two files", () => upload(new Blob(["a"]), new Blob(["b"]))],
    ["a body that is not form data", () => new Request("http://localhost/api/csv/check", { method: "POST", body: "x", headers: { "content-type": "multipart/form-data; boundary=x" } })],
  ])("answers 400 for %s", async (_, request) => {
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Päringus pole CSV-faili.");
  });

  it("accepts a file of exactly 1 MB and refuses one byte more", async () => {
    const header = "date,start,end\n";
    const exact = new Blob([header + " ".repeat(MB - header.length)]);
    expect((await POST(upload(exact))).status).toBe(200);
    const response = await POST(upload(new Blob([header + " ".repeat(MB - header.length + 1)])));
    expect(response.status).toBe(413);
  });

  it("refuses a body whose Content-Length is too large before reading it", async () => {
    const request = new Request("http://localhost/api/csv/check", {
      method: "POST",
      body: "x",
      headers: { "content-length": String(MB + 65_537) },
    });
    const formData = vi.spyOn(request, "formData");
    expect((await POST(request)).status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
  });
});
