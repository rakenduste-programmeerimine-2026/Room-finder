import { describe, expect, it } from "vitest";
import { adminContract } from "./contracts/admin.contract";
import { createStubAdmin } from "./admin-stub";

adminContract(createStubAdmin);

describe("createStubAdmin", () => {
  it("applies a class rule to its rooms at once, unless a room overrides it", async () => {
    const admin = createStubAdmin();
    await admin.setRoomOverrides("DEMO-303", { complexity: "institute_permission", restricted: null });
    await admin.saveClassRule("SPE", { complexity: "google_form", restricted: false, synced: false });
    const spe = (await admin.rooms()).filter((r) => r.asioClass === "SPE");
    expect(spe.map(({ code, complexity, restricted, active }) => ({ code, complexity, restricted, active }))).toEqual([
      { code: "DEMO-302", complexity: "google_form", restricted: false, active: false },
      { code: "DEMO-303", complexity: "institute_permission", restricted: true, active: false }, // its own *
    ]);
  });

  it("matches a queued type trimmed and in any case", async () => {
    const admin = createStubAdmin();
    await admin.decideEventType("  ÕPITUBA ", "approved");
    expect((await admin.eventTypeQueue()).map((q) => q.eventType)).toEqual(["häkaton"]);
  });
});
