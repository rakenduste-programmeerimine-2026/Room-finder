// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { semesterContract } from "./contracts/semester.contract";
import { createSemesterAdapter } from "./semester";

// Outside a Next.js request there is no request scope; the route only marks itself per-request.
vi.mock("next/server", () => ({ connection: async () => {} }));
const route = await import("@/app/api/semester/route");

/** Sends the request to the real route handler instead of the network. */
const toRoute: typeof fetch = async () => route.GET();

semesterContract(() => createSemesterAdapter(toRoute));

describe("Semester adapter", () => {
  it("asks GET /api/semester", async () => {
    const send = vi.fn(async () => Response.json({ nextStart: "2027-08-31T21:00:00Z" }));
    expect(await createSemesterAdapter(send).nextStart()).toBe("2027-08-31T21:00:00Z");
    expect(send).toHaveBeenCalledWith("/api/semester");
  });

  it("passes on the route's error message", async () => {
    const send = async () => Response.json({ error: "Viga." }, { status: 500 });
    await expect(createSemesterAdapter(send).nextStart()).rejects.toThrow("Viga.");
  });

  it.each([
    ["a body that is not JSON", () => new Response("<html>", { status: 502 })],
    ["a body without the date", () => Response.json({})],
  ])("fails with its own message on %s", async (_name, answer) => {
    await expect(createSemesterAdapter(async () => answer()).nextStart()).rejects.toThrow("Järgmise poolaasta algust ei õnnestunud laadida.");
  });
});
