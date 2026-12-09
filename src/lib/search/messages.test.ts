// @vitest-environment node
import { describe, expect, it } from "vitest";
import { AsioError, type AsioErrorKind } from "@/lib/asio/types";
import { MatchError, type MatchErrorCode } from "@/lib/matching/types";
import { MAX_ERROR_LENGTH, errorMessage } from "./messages";
import { SearchError, type SearchErrorCode } from "./search";

describe("errorMessage", () => {
  const searchCodes: SearchErrorCode[] = [
    "budget_too_small",
    "unstable",
    "rooms_not_in_asio",
    "rooms_not_in_catalogue",
    "rooms_inactive",
    "curriculum_without_asio_id",
    "not_configured",
    "deadline",
  ];
  const asioKinds: AsioErrorKind[] = ["http", "network", "layout", "budget", "deadline"];
  const matchCodes: MatchErrorCode[] = ["day_too_long", "too_many_starts", "too_many_weeks", "too_many_pairs", "invalid_weight", "solver_failed"];
  const errors = [
    ...searchCodes.map((code) => new SearchError(code, "internal detail", ["DEMO-1"])),
    ...asioKinds.map((kind) => new AsioError(kind, "internal detail")),
    ...matchCodes.map((code) => new MatchError(code, "internal detail")),
  ];

  it.each(errors.map((e) => [e.name, e]))("gives %s an Estonian message without internals", (_name, error) => {
    const text = errorMessage(error);
    expect(text).not.toContain("internal detail");
    expect(text).toMatch(/[.]$/);
    expect(text.length).toBeGreaterThan(10);
  });

  it("names the rooms the user must remove", () => {
    expect(errorMessage(new SearchError("rooms_not_in_asio", "x", ["DEMO-101", "DEMO-102"]))).toBe(
      "Neid ruume ASIOs ei ole: DEMO-101, DEMO-102. Eemalda need ruumide grupist.",
    );
  });

  it.each([new Error("Solver: HTTP 500"), "a string", null])("gives an unexpected error (%s) a generic message", (error) => {
    expect(errorMessage(error)).toBe("Otsing ebaõnnestus ootamatu vea tõttu. Proovi uuesti.");
  });

  it("keeps a message within the column's 1000 characters, even with many rooms", () => {
    const rooms = Array.from({ length: 200 }, (_, i) => `DEMO-ROOM-${i}`);
    const text = errorMessage(new SearchError("rooms_not_in_asio", "x", rooms));
    expect(text.length).toBe(MAX_ERROR_LENGTH);
    expect(text.endsWith("…")).toBe(true);
  });
});
