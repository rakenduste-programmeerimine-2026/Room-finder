import { describe, expect, it } from "vitest";
import { candidateStarts } from "../candidates";
import { MINUTE, toMs } from "../intervals";
import { bruteForceStarts, randomInput } from "./random-input";

const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);

describe("random inputs (#65)", () => {
  it("give the same starts by brute force as candidateStarts", () => {
    for (const seed of SEEDS) {
      const i = randomInput(seed);
      expect(candidateStarts(i.timeWindows, i.durationMinutes), `seed ${seed}`).toEqual(bruteForceStarts(i.timeWindows, i.durationMinutes));
    }
  });

  it("reach the cases joining across days needs: midnight, shifted and long days, off-grid starts", () => {
    let acrossMidnight = 0;
    let shiftedPeriod = 0;
    let longDay = 0;
    let offGrid = 0;
    for (const seed of SEEDS) {
      const i = randomInput(seed);
      const duration = i.durationMinutes * MINUTE;
      const starts = bruteForceStarts(i.timeWindows, i.durationMinutes);
      if (starts.some((s) => Math.floor(s / 86_400_000) !== Math.floor((s + duration - 1) / 86_400_000))) acrossMidnight++;
      const days = i.timeWindows.flatMap((p) => p.days);
      if (days.some((d) => !d.start.endsWith("T00:00:00Z"))) shiftedPeriod++;
      if (days.some((d) => toMs(d.end) - toMs(d.start) > 25 * 3_600_000)) longDay++;
      if (starts.some((s) => (s / MINUTE) % 15 !== 0)) offGrid++;
    }
    // Each case appears in at least a few of the 300 inputs, so the property tests cover it.
    expect(acrossMidnight).toBeGreaterThanOrEqual(10);
    expect(shiftedPeriod).toBeGreaterThanOrEqual(10);
    expect(longDay).toBeGreaterThanOrEqual(10);
    expect(offGrid).toBeGreaterThanOrEqual(10);
  });
});
