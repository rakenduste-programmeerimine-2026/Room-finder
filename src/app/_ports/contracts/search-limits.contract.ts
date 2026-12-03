import { describe, expect, it } from "vitest";
import type { TimeWindows } from "@/app/_lib/time/time-windows";
import type { SearchLimits } from "../ports";

const DAY: TimeWindows = [
  {
    source: "tool",
    start: "2026-12-14T22:00:00Z",
    end: "2026-12-15T22:00:00Z",
    days: [{ start: "2026-12-14T22:00:00Z", end: "2026-12-15T22:00:00Z", ranges: [] }],
  },
];

/** What the UI relies on from any SearchLimits adapter (#50). */
export function searchLimitsContract(make: () => SearchLimits): void {
  describe("SearchLimits contract", () => {
    it("gives whole numbers with min ≤ max and a positive budget", () => {
      for (const counts of [{ curricula: 0, rooms: 1 }, { curricula: 20, rooms: 200 }]) {
        const { min, max, budget } = make().fetches({ ...counts, windows: DAY });
        expect([min, max, budget].every(Number.isInteger)).toBe(true);
        expect(0 < min && min <= max).toBe(true);
        expect(budget).toBeGreaterThan(0);
      }
    });

    it("needs nothing without rooms or times", () => {
      expect(make().fetches({ curricula: 3, rooms: 0, windows: DAY })).toMatchObject({ min: 0, max: 0 });
      expect(make().fetches({ curricula: 3, rooms: 2, windows: [] })).toMatchObject({ min: 0, max: 0 });
    });
  });
}
