/**
 * Domain types of the time and room matching (#22, docs/matching/solver.md).
 * Server code only. Nothing here imports from `src/app/`: the search endpoint
 * (#23) maps these to the `SearchResult` port and to `searches.result`.
 */

/** "YYYY-MM-DDTHH:MM:SSZ", always UTC (data model 4.5). */
export type UtcInstant = string;
export type Interval = { start: UtcInstant; end: UtcInstant };

/** `searches.time_windows` (data model 5.4): period → day → range → slot. */
export type TimeWindows = {
  start: UtcInstant;
  end: UtcInstant;
  /** Where the period came from; the matching treats both alike. */
  source?: "tool" | "csv";
  days: {
    start: UtcInstant;
    end: UtcInstant;
    ranges: (Interval & { slots?: Interval[] })[];
  }[];
}[];

export const COMPLEXITIES = [
  "google_form",
  "institute_permission",
  "university_permission",
  "contact_owner",
  "other",
] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

/** Data model 5.3: 1 = no penalty, 0 = the room is excluded (#22, Q3). */
export const DEFAULT_COMPLEXITY_WEIGHTS: Record<Complexity, number> = {
  google_form: 1,
  contact_owner: 0.7,
  institute_permission: 0.6,
  university_permission: 0.4,
  other: 0.3,
};

/** A ranked room with its ASIO bookings in the search horizon. */
export type MatchRoom = {
  code: string;
  capacity: number;
  complexity: Complexity;
  busy: Interval[];
};

/** A class of a curriculum; `course` is the course code when the user chose courses. */
export type MatchClass = Interval & { course?: string };

/** A ranked curriculum with the classes that count for it in the search horizon. */
export type MatchCurriculum = { classes: MatchClass[] };

export type MatchInput = {
  durationMinutes: number;
  attendees: number | null;
  /** Only the weights that differ from the defaults. */
  weights: Partial<Record<Complexity, number>>;
  timeWindows: TimeWindows;
  /** In rank order: index 0 is the most preferred room. */
  rooms: MatchRoom[];
  /** In rank order: index 0 matters most; empty when no curricula were chosen. */
  curricula: MatchCurriculum[];
};

export type MatchBest = {
  /** Index into `MatchInput.rooms`. */
  room: number;
  start: UtcInstant;
  end: UtcInstant;
  /** 0–1, for display only. */
  score: number;
};

export type MatchClash = {
  /** Index into `MatchInput.curricula`. */
  curriculum: number;
  course?: string;
  conflicts: Interval[];
};

export type MatchResult = { best: MatchBest | null; clashes: MatchClash[] };

export type MatchErrorCode =
  /** No longer raised: days may be any interval (#31 Decisions). Kept until #23's messages drop it. */
  | "day_too_long"
  | "too_many_starts"
  | "too_many_weeks"
  | "too_many_pairs"
  | "invalid_weight"
  | "solver_failed";

/** A search that cannot be answered; #23 writes the message to `searches.error`. */
export class MatchError extends Error {
  constructor(
    readonly code: MatchErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MatchError";
  }
}
