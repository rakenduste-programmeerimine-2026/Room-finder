import { describe, expect, it } from "vitest";
import { buildingOf, byCode, instituteOf } from "./institutes";

const rows = byCode([
  { code: "KAALB", university: "TLÜ", institute: "Haridusteaduste instituut" },
  { code: "HKIFR", university: "Tallinna Ülikooli kolledž", institute: "Haapsalu kolledž" },
  { code: "RIRIB-2 ok", university: "TLÜ", institute: "Eraldi" },
]);

describe("instituteOf", () => {
  it.each([
    ["an exact code", "KAALB", "TLÜ", "Haridusteaduste instituut"],
    ["a college code", "HKIFR", "Tallinna Ülikooli kolledž", "Haapsalu kolledž"],
    ["a code with a '-' suffix, by its base", "KAALB-1sõ", "TLÜ", "Haridusteaduste instituut"],
    ["a code with a space suffix, by its base", "KAALB 2", "TLÜ", "Haridusteaduste instituut"],
    ["an exact row before its base", "RIRIB-2 ok", "TLÜ", "Eraldi"],
    ["an unknown code", "XYZB", "TLÜ", "teadmata"],
    ["a university-wide code whose base is not a row", "A-ERASMUS", "TLÜ", "teadmata"],
    ["an empty code", "", "TLÜ", "teadmata"],
  ])("gives %s its place", (_, code, university, institute) => {
    expect(instituteOf(code, rows)).toEqual({ university, institute });
  });

  it("is case-sensitive, as ASIO's codes are", () => {
    expect(instituteOf("kaalb", rows).institute).toBe("teadmata");
  });
});

describe("buildingOf (#120)", () => {
  it.each([
    ["Haapsalu kolledž", "Haapsalu kolledž"],
    ["Digitehnoloogiate instituut", "Peamaja"],
    ["teadmata", "Peamaja"],
    ["haapsalu kolledž", "Peamaja"],
  ])("puts institute %s in %s", (institute, building) => {
    expect(buildingOf(institute)).toBe(building);
  });
});
