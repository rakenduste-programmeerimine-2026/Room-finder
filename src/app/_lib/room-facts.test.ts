import { describe, expect, it } from "vitest";
import { buildingOf, classWords } from "./room-facts";

describe("buildingOf", () => {
  it.each([
    ["A-002", "Astra"],
    ["M-648", "Mare"],
    ["N-416", "Nova"],
    ["S-238", null], // probably Silva, Terra and Vita: not seen yet
    ["T-10", null],
    ["V-101", null],
    ["Li12-1", null], // not known
    ["ELU-1", null],
    ["DEMO-101", null],
    ["A002", null], // no dash: not a building code
    ["-1", null],
    ["a-002", null], // ASIO writes the prefix in capitals
  ])("%s → %s", (code, building) => {
    expect(buildingOf(code)).toBe(building);
  });
});

describe("classWords", () => {
  it.each([
    ["ARV", "arvutiklass"],
    ["AUD10-20", "auditoorium 10–20 kohta"],
    ["AUD71-100", "auditoorium 71–100 kohta"],
    ["AUDyle100", "auditoorium üle 100 koha"],
    ["NOU", "nõupidamisruum"],
    ["SPE", "spetsiaalotstarbeline ruum"],
    ["ÜLD", "üldruum"],
    ["VÄLIS", "ülikooliväline tegevuskoht"],
    ["RAK", "Rakvere kolledž"],
    ["UUS", "UUS"], // a class ASIO adds later, as it writes it
  ])("%s → %s", (asioClass, words) => {
    expect(classWords(asioClass)).toBe(words);
  });
});
