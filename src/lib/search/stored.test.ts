// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { MatchResult, TimeWindows } from "@/lib/matching/types";
import { toRequest, toStoredResult, type RoomRow, type SearchRow, type StoredCurriculum } from "./stored";

const day = { start: "2026-11-30T22:00:00Z", end: "2026-12-01T22:00:00Z" };
const windows = (rangeEnd: string): TimeWindows => [
  { source: "csv", start: day.start, end: day.end, days: [{ ...day, ranges: [{ start: "2026-12-01T08:00:00Z", end: rangeEnd }] }] },
];
const curriculum = (asio_id: string | undefined, courses?: StoredCourseList): StoredCurriculum => ({
  ...(asio_id === undefined ? {} : { asio_id }),
  university: "TLÜ",
  building: "Demo maja",
  institute: "Demo instituut",
  degree_level: "Bakalaureuseõpe",
  programme: "Demo informaatika",
  ...(courses ? { courses } : {}),
});
type StoredCourseList = { code: string; name: string }[];

const rooms: RoomRow[] = [
  { code: "DEMO-101", capacity: 20, complexity: "google_form", active: true },
  { code: "DEMO-102", capacity: 40, complexity: "institute_permission", active: true },
];
function row(overrides: Partial<SearchRow> = {}): SearchRow {
  return {
    id: "s1",
    duration_minutes: 60,
    attendees: 10,
    room_items: [{ room_code: "DEMO-102" }, { room_code: "DEMO-101" }],
    complexity_weights: { google_form: 0.9 },
    time_windows: windows("2026-12-01T12:00:00Z"),
    curricula: null,
    ...overrides,
  };
}

describe("toRequest", () => {
  it("keeps the rank order of the rooms, with their capacity and class from `rooms`", () => {
    const { request } = toRequest(row(), rooms);
    expect(request.rooms).toEqual([
      { code: "DEMO-102", capacity: 40, complexity: "institute_permission" },
      { code: "DEMO-101", capacity: 20, complexity: "google_form" },
    ]);
    expect(request).toMatchObject({ durationMinutes: 60, attendees: 10, weights: { google_form: 0.9 }, curricula: [] });
  });

  it("counts an unknown capacity as 0 until an admin sets it (#49 Decisions)", () => {
    const unknown: RoomRow[] = [{ code: "DEMO-101", capacity: null, complexity: "google_form", active: true }];
    const { request } = toRequest(row({ room_items: [{ room_code: "DEMO-101" }] }), unknown);
    expect(request.rooms).toEqual([{ code: "DEMO-101", capacity: 0, complexity: "google_form" }]);
  });

  it("accepts CSV times only (#23 Decisions: valid for point 1.2)", () => {
    expect(toRequest(row(), rooms).request.timeWindows[0].source).toBe("csv");
  });

  it("reads each curriculum as its ASIO group, with its chosen course codes", () => {
    const { request } = toRequest(
      row({
        curricula: [
          curriculum("DEMO-1", [{ code: "DEM6001.DT", name: "Demo aine" }]),
          curriculum("DEMO-2", []),
          curriculum("DEMO-3"),
        ],
      }),
      rooms,
    );
    expect(request.curricula).toEqual([
      { groups: ["DEMO-1"], courses: ["DEM6001.DT"] },
      { groups: ["DEMO-2"], courses: null }, // empty: the whole curriculum (data model 5.2)
      { groups: ["DEMO-3"], courses: null },
    ]);
  });

  it("fails, naming them, for room codes `rooms` does not have", () => {
    expect(() => toRequest(row({ room_items: [{ room_code: "DEMO-999" }, { room_code: "DEMO-101" }] }), rooms)).toThrow(
      expect.objectContaining({ code: "rooms_not_in_catalogue", details: ["DEMO-999"] }),
    );
  });

  it("leaves inactive rooms out and keeps the order of the rest", () => {
    const some: RoomRow[] = [rooms[0], { ...rooms[1], active: false }];
    const { request } = toRequest(row({ room_items: [{ room_code: "DEMO-102" }, { room_code: "DEMO-101" }] }), some);
    expect(request.rooms.map((r) => r.code)).toEqual(["DEMO-101"]);
  });

  it("fails, naming them, when every chosen room is inactive", () => {
    const none: RoomRow[] = rooms.map((r) => ({ ...r, active: false }));
    expect(() => toRequest(row({ room_items: [{ room_code: "DEMO-102" }, { room_code: "DEMO-101" }] }), none)).toThrow(
      expect.objectContaining({ code: "rooms_inactive", details: ["DEMO-102", "DEMO-101"] }),
    );
  });

  it.each(["", undefined])("fails for a curriculum whose asio_id is %j", (asioId) => {
    expect(() => toRequest(row({ curricula: [curriculum(asioId as string | undefined)] }), rooms)).toThrow(
      expect.objectContaining({ code: "curriculum_without_asio_id" }),
    );
  });
});

describe("toStoredResult", () => {
  const items = [curriculum("DEMO-1", [{ code: "DEM6001.DT", name: "Demo aine" }]), curriculum("DEMO-2")];
  const loaded = toRequest(row({ curricula: items }), rooms);
  const conflict = { start: "2026-12-01T08:15:00Z", end: "2026-12-01T09:45:00Z" };
  const result: MatchResult = {
    best: { room: 1, start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z", score: 0.42 },
    clashes: [
      { curriculum: 0, course: "DEM6001.DT", conflicts: [conflict] },
      { curriculum: 0, course: "DEM6009.DT", conflicts: [conflict] }, // not in the stored list
      { curriculum: 1, conflicts: [conflict] },
    ],
  };

  it("names the room by code and returns each curriculum and course as stored", () => {
    expect(toStoredResult(loaded, result, "2027-02-01T22:00:00Z", "2026-11-29T10:01:00Z")).toEqual({
      best: { room_code: "DEMO-101", start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:00:00Z", score: 0.42 },
      unsuitable_groups: [
        { curriculum: items[0], course: { code: "DEM6001.DT", name: "Demo aine" }, conflicts: [conflict] },
        { curriculum: items[0], course: { code: "DEM6009.DT", name: "DEM6009.DT" }, conflicts: [conflict] },
        { curriculum: items[1], conflicts: [conflict] },
      ],
      warnings: [],
      checked_at: "2026-11-29T10:01:00Z",
    });
  });

  it("answers no time and no check time when nothing fits", () => {
    expect(toStoredResult(loaded, { best: null, clashes: [] }, "2027-02-01T22:00:00Z", null)).toEqual({
      best: null,
      unsuitable_groups: [],
      warnings: [],
      checked_at: null,
    });
    // A check time with no best is not stored: nothing was checked.
    expect(toStoredResult(loaded, { best: null, clashes: [] }, "2027-02-01T22:00:00Z", "2026-11-29T10:01:00Z").checked_at).toBeNull();
  });

  it.each([
    ["ends before the next semester", "2026-12-01T11:59:59Z", "2026-12-01T12:00:00Z", []],
    ["ends exactly at its start", "2026-12-01T12:00:00Z", "2026-12-01T12:00:00Z", []],
    ["reaches one second into it", "2026-12-01T12:00:01Z", "2026-12-01T12:00:00Z", ["next_semester"]],
  ])("warns when a range %s", (_name, rangeEnd, nextStart, warnings) => {
    const reaching = toRequest(row({ time_windows: windows(rangeEnd) }), rooms);
    expect(toStoredResult(reaching, { best: null, clashes: [] }, nextStart, null).warnings).toEqual(warnings);
  });
});
