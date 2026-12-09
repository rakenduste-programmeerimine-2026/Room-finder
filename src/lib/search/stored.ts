/**
 * The search as the database keeps it (`searches`, data model 4.3 and 5) and
 * the conversions to and from the search core. Pure functions: no database.
 */
import type { Complexity, MatchResult, TimeWindows, UtcInstant } from "@/lib/matching/types";
import { SearchError, type SearchRequest } from "./search";

/** Data model 5.2. */
export type StoredCourse = { code: string; name: string };
export type StoredCurriculum = {
  asio_id?: string;
  university: string;
  building: string;
  institute: string;
  degree_level: string;
  programme: string;
  specialisation?: string;
  courses?: StoredCourse[];
};

/** Data model 5.5. */
export type StoredResult = {
  best: { room_code: string; start: UtcInstant; end: UtcInstant; score: number } | null;
  unsuitable_groups: { curriculum: StoredCurriculum; course?: StoredCourse; conflicts: { start: UtcInstant; end: UtcInstant }[] }[];
  warnings: "next_semester"[];
  /** When the final ASIO check read the oldest of best's pages (#96); null when nothing fits. */
  checked_at: UtcInstant | null;
};

/** The columns of a search row the matching needs. */
export type SearchRow = {
  id: string;
  duration_minutes: number;
  attendees: number | null;
  room_items: unknown;
  complexity_weights: unknown;
  time_windows: unknown;
  curricula: unknown;
};

/**
 * A room as `rooms_effective` gives it (#69): the admin's capacity over ASIO's, null when neither
 * is known (#64, #49); the effective booking type; inactive when ASIO no longer lists it or its
 * class is not synced.
 */
export type RoomRow = { code: string; capacity: number | null; complexity: Complexity; active: boolean };

export type LoadedSearch = { id: string; request: SearchRequest; curricula: StoredCurriculum[] };

/**
 * The search core's request from a stored search and its rooms. The database
 * has checked the shapes (data model 5); this checks what the search needs.
 */
export function toRequest(row: SearchRow, rooms: RoomRow[]): LoadedSearch {
  const codes = (row.room_items as { room_code: string }[]).map((item) => item.room_code);
  const byCode = new Map(rooms.map((room) => [room.code, room]));
  const unknown = codes.filter((code) => !byCode.has(code));
  if (unknown.length > 0) {
    throw new SearchError("rooms_not_in_catalogue", `No rooms rows for ${unknown.join(", ")}`, unknown);
  }
  // Inactive rooms are left out; only when none is left does the search fail (the backend role,
  // 2026-12-09: "Leave inactive out (Recommended)").
  const active = codes.filter((code) => byCode.get(code)!.active);
  if (active.length === 0) {
    throw new SearchError("rooms_inactive", `Every room is inactive: ${codes.join(", ")}`, codes);
  }
  const curricula = (row.curricula ?? []) as StoredCurriculum[];
  if (curricula.some((c) => !c.asio_id)) {
    throw new SearchError("curriculum_without_asio_id", "A curriculum has no asio_id");
  }
  return {
    id: row.id,
    curricula,
    request: {
      durationMinutes: row.duration_minutes,
      attendees: row.attendees,
      weights: row.complexity_weights as SearchRequest["weights"],
      timeWindows: row.time_windows as TimeWindows,
      rooms: active.map((code) => {
        const { capacity, complexity } = byCode.get(code)!;
        // An unknown capacity counts as 0, so the room is searched without an attendee count and
        // left out with one, until an admin sets it (#49 Decisions: "Admin only (Recommended)").
        return { code, capacity: capacity ?? 0, complexity };
      }),
      // A curriculum item is one ASIO study-year group (#32), read as it is (#23).
      curricula: curricula.map((c) => ({
        groups: [c.asio_id!],
        courses: c.courses && c.courses.length > 0 ? c.courses.map((course) => course.code) : null,
      })),
    },
  };
}

/**
 * The stored result (data model 5.5). The next-semester warning is set when
 * any requested range ends after the cut-off (#20 Decisions: "Range ends after
 * cut-off (Recommended)"). `checkedAt` is the search's fresh check (#96).
 */
export function toStoredResult(
  loaded: LoadedSearch,
  result: MatchResult,
  nextSemesterStart: UtcInstant,
  checkedAt: UtcInstant | null,
): StoredResult {
  const { request, curricula } = loaded;
  const best = result.best && {
    room_code: request.rooms[result.best.room].code,
    start: result.best.start,
    end: result.best.end,
    score: result.best.score,
  };
  const unsuitable_groups = result.clashes.map((clash) => {
    const curriculum = curricula[clash.curriculum];
    const course =
      clash.course === undefined
        ? undefined
        : (curriculum.courses?.find((c) => c.code === clash.course) ?? { code: clash.course, name: clash.course });
    return { curriculum, ...(course ? { course } : {}), conflicts: clash.conflicts };
  });
  const reaches = request.timeWindows.some((period) =>
    period.days.some((day) => day.ranges.some((range) => range.end > nextSemesterStart)), // slots lie inside their range
  );
  return { best, unsuitable_groups, warnings: reaches ? ["next_semester"] : [], checked_at: best ? checkedAt : null };
}
