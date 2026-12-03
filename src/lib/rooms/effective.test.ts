import { describe, expect, it } from "vitest";
import type { ClassRule } from "./classes";
import { effectiveRoom, type StoredRoom } from "./effective";

const rules: Record<string, ClassRule> = {
  ARV: { complexity: "institute_permission", restricted: true, synced: true },
  AUD10: { complexity: null, restricted: false, synced: true },
  VÄLIS: { complexity: null, restricted: true, synced: false },
};
const room = (over: Partial<StoredRoom> = {}): StoredRoom => ({
  asioClass: "AUD10",
  ownRestricted: false,
  active: true,
  handComplexity: "google_form",
  complexityOverride: null,
  restrictedOverride: null,
  ...over,
});

describe("effectiveRoom: booking type", () => {
  it.each([
    ["the override beats the class rule", { asioClass: "ARV", complexityOverride: "contact_owner" }, "contact_owner"],
    ["the class rule beats the hand-set value", { asioClass: "ARV" }, "institute_permission"],
    ["the hand-set value where the class sets none", { asioClass: "AUD10" }, "google_form"],
    ["the hand-set value for an unknown class", { asioClass: null }, "google_form"],
    ["the hand-set value for a class without a rule", { asioClass: "NEW" }, "google_form"],
    ["the override for a class without a rule", { asioClass: "NEW", complexityOverride: "other" }, "other"],
  ] as const)("%s", (_name, over, complexity) => {
    expect(effectiveRoom(room(over), rules).complexity).toBe(complexity);
  });
});

describe("effectiveRoom: restricted (\"Override, but ASIO's * stays\")", () => {
  // own "*" × override × class rule: all 12 combinations.
  const cases: [boolean, boolean | null, string, boolean][] = [];
  for (const own of [false, true])
    for (const override of [null, false, true])
      for (const asioClass of ["AUD10", "ARV"]) {
        const fromClass = asioClass === "ARV";
        cases.push([own, override, asioClass, own || (override ?? fromClass)]);
      }

  it.each(cases)("own %s, override %s, class %s → %s", (own, override, asioClass, restricted) => {
    expect(effectiveRoom(room({ ownRestricted: own, restrictedOverride: override, asioClass }), rules).restricted).toBe(restricted);
  });

  it("never lifts ASIO's own *, even with a false override on an unrestricted class", () => {
    expect(effectiveRoom(room({ ownRestricted: true, restrictedOverride: false }), rules).restricted).toBe(true);
  });

  it("lets a false override lift the class's restriction", () => {
    expect(effectiveRoom(room({ asioClass: "ARV", restrictedOverride: false }), rules).restricted).toBe(false);
  });
});

describe("effectiveRoom: active", () => {
  it.each([
    ["listed, synced class", { asioClass: "AUD10" }, true],
    ["listed, class not synced", { asioClass: "VÄLIS" }, false],
    ["no longer listed", { active: false }, false],
    ["listed, unknown class", { asioClass: null }, true],
    ["listed, class without a rule", { asioClass: "NEW" }, true],
  ] as const)("%s", (_name, over, active) => {
    expect(effectiveRoom(room(over), rules).active).toBe(active);
  });

  it("follows a rule change at once, with the stored room unchanged", () => {
    const stored = room({ asioClass: "VÄLIS" });
    expect(effectiveRoom(stored, rules).active).toBe(false);
    expect(effectiveRoom(stored, { ...rules, VÄLIS: { ...rules.VÄLIS, synced: true } }).active).toBe(true);
  });
});
