import { describe, expect, it } from "vitest";
import { MAX_STARTS, MAX_WEEKS, candidateStarts, weekOf } from "../candidates";
import { toInstant, toMs } from "../intervals";
import { MAX_PAIRS, buildProblem } from "../problem";
import { COMPLEXITIES } from "../types";
import { maxRoomsPerStart } from "./random-input";
import { SEMESTER_START, SEMESTER_WEEKS, hardestSemester, tallinn } from "./tlu-model";

describe("tallinn", () => {
  it.each([
    ["a summer-time day", "2026-10-24", 0, "2026-10-23T21:00:00Z"],
    ["the 25-hour day of the autumn change", "2026-10-25", 0, "2026-10-24T21:00:00Z"],
    ["the day after it, in winter time", "2026-10-26", 0, "2026-10-25T22:00:00Z"],
    ["the 23-hour day of the spring change", "2027-03-28", 0, "2027-03-27T22:00:00Z"],
    ["the day after it, in summer time", "2027-03-29", 0, "2027-03-28T21:00:00Z"],
    ["08:15 on a winter day", "2026-12-01", 8 * 60 + 15, "2026-12-01T06:15:00Z"],
  ])("converts %s", (_name, date, minutes, utc) => {
    expect(toInstant(tallinn(date, minutes))).toBe(utc);
  });
});

describe("hardestSemester", () => {
  const input = hardestSemester();
  const starts = candidateStarts(input.timeWindows, input.durationMinutes);

  it("is at the caps the search allows", () => {
    expect(input.rooms).toHaveLength(200);
    expect(input.curricula).toHaveLength(200);
    expect(new Set(starts.map(weekOf)).size).toBe(MAX_WEEKS);
    expect(starts.length).toBeGreaterThan(10_000);
    expect(starts.length).toBeLessThanOrEqual(MAX_STARTS);
  });

  it("crosses both daylight-saving changes", () => {
    const first = toMs(`${SEMESTER_START}T00:00:00Z`);
    expect(starts[0]).toBeGreaterThan(first - 86_400_000);
    expect(starts.some((s) => s > toMs("2026-10-25T01:00:00Z") && s < toMs("2026-10-26T00:00:00Z"))).toBe(true);
    expect(starts.at(-1)!).toBeGreaterThan(toMs("2027-03-28T01:00:00Z"));
    expect(SEMESTER_WEEKS).toBe(MAX_WEEKS);
  });

  it("uses only DEMO codes, so nothing looks like a real TLÜ room", () => {
    expect(input.rooms.every((room) => room.code.startsWith("DEMO-"))).toBe(true);
    expect(new Set(input.rooms.map((room) => room.code)).size).toBe(200);
  });

  it("ranks rooms against their weights, so rank and weight pull apart", () => {
    expect(input.rooms[0].complexity).toBe("university_permission");
    expect(input.rooms[199].complexity).toBe("other");
    expect(input.rooms.slice(90, 150).every((room) => room.complexity === "google_form")).toBe(true);
  });

  it.each([
    { windows: "everything", attendees: 40 },
    { windows: "everything", attendees: null },
    { windows: "teaching-weekdays", attendees: null },
  ] as const)("keeps at most one room per complexity class at each start (%o)", (scenario) => {
    const { problem, starts: s } = buildProblem(hardestSemester(scenario));
    expect(problem.pairRoom.length).toBeGreaterThan(0);
    expect(maxRoomsPerStart(problem)).toBeLessThanOrEqual(COMPLEXITIES.length);
    expect(problem.pairRoom.length).toBeLessThanOrEqual(COMPLEXITIES.length * s.length);
  });

  it("puts the 100k pair cap at the bound: 5 classes × 20k starts", () => {
    expect(MAX_PAIRS).toBe(COMPLEXITIES.length * MAX_STARTS);
  });
}, 60_000);
