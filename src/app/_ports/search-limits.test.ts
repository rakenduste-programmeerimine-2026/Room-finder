import { describe, expect, it } from "vitest";
import { buildTimeWindows } from "@/app/_lib/time/time-windows";
import { searchLimitsContract } from "./contracts/search-limits.contract";
import { createSearchLimitsAdapter } from "./search-limits";

searchLimitsContract(createSearchLimitsAdapter);

const windows = (...dates: string[]) => {
  const built = buildTimeWindows(dates.map((date) => ({ date, ranges: [{ start: "10:00", end: "11:00" }] })), 60);
  if (!built.ok) throw new Error("invalid fixture");
  return built.windows;
};
const fetches = (curricula: number, rooms: number, dates: string[]) =>
  createSearchLimitsAdapter().fetches({ curricula, rooms, windows: windows(...dates) });

describe("SearchLimits adapter", () => {
  it("counts one ASIO week for days of the same Tallinn week, Monday to Sunday", () => {
    // min 2 × (0 + 1); max (0 + 2) × 1 week + (0 + 1)
    expect(fetches(0, 2, ["2026-11-30", "2026-12-06"])).toEqual({ min: 2, max: 3, budget: 150 });
  });

  it("counts two weeks across Sunday and Monday", () => {
    expect(fetches(0, 2, ["2026-12-06", "2026-12-07"])).toEqual({ min: 2, max: 5, budget: 150 });
  });

  it("counts curricula as ASIO groups", () => {
    expect(fetches(3, 2, ["2026-12-01"])).toEqual({ min: 8, max: 9, budget: 150 });
  });

  it("does not cap the upper bound at the budget, so the UI can warn", () => {
    expect(fetches(20, 200, ["2026-12-01"])).toEqual({ min: 42, max: 241, budget: 150 });
  });
});
