import type { UtcInstant } from "@/app/_lib/time/tallinn";
import type { Interval, TimeWindows } from "@/app/_lib/time/time-windows";

/**
 * What the UI needs from the backend. One small interface per capability; the
 * backend role writes the real adapters, which must pass the suites in
 * ./contracts. Ports are added as their UI issues start. Arguments and results
 * are plain, serialisable data, so a Server Action can implement a method.
 */

/** The next semester, for the warning in point 1.2 (#26, #20). */
export interface Semester {
  /**
   * From when requested times get the next-semester warning: the UTC instant of
   * local midnight on the first day at risk. Usually a semester start; an admin
   * may set another day (#20).
   */
  nextStart(): Promise<UtcInstant>;
}

/** How hard a room is to get (`room_acquisition_complexity`, data model 4.1). */
export const COMPLEXITIES = [
  "google_form",
  "institute_permission",
  "university_permission",
  "contact_owner",
  "other",
] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

/** A room in the catalogue (`rooms`, data model 4.1). */
export type Room = {
  code: string;
  /** Seats, or null when unknown (#49): such a room is never filtered out as too small. */
  capacity: number | null;
  bookableForTeaching: boolean;
  /** Name variants the room can be found by. */
  aliases: string[];
  complexity: Complexity;
  /** Event types the room suits. */
  eventTypes: string[];
  /** ASIO lists the room with "*": usage restrictions apply (#53, #55). */
  restricted: boolean;
  /** False once ASIO no longer lists the room; it is kept for saved groups (#53, #55). */
  active: boolean;
  /** ASIO's room class ("Ressursi klass", e.g. "ARV"), or null when not known (#69, #71). */
  asioClass: string | null;
  /** ASIO's note on the room, such as who manages it and how to ask for it, or null (#100, #71). */
  note: string | null;
};

/** The room catalogue for points 1 and 1.1 (#25, #40). */
export interface Rooms {
  /** Every room, in any order. */
  list(): Promise<Room[]>;
}

/** When the room list was read from ASIO (#54, #55). */
export type RoomSyncState = {
  /** The last read, or null if the list was never read. */
  lastSyncedAt: UtcInstant | null;
  /** From when a refresh is allowed again, or null if it is allowed now. */
  nextRefreshAt: UtcInstant | null;
};

/** The room list's refresh, at most once per 24 hours for everyone together (#54, #55). */
export interface RoomSync {
  /** The sync state, or null while it cannot be read. */
  state(): Promise<RoomSyncState | null>;
  /** Reads the list from ASIO now if allowed; `refreshed` says whether it did. Rejects with a message to show. */
  refresh(): Promise<RoomSyncState & { refreshed: boolean }>;
}

/** One of the user's saved room groups (`saved_groups` with kind `room`, data model 4.2). */
export type RoomGroup = {
  id: string;
  name: string;
  /** Room codes in rank order: the first is the most preferred. */
  roomCodes: string[];
};

/** Saving a named group: a taken name is an expected answer; any other failure rejects the promise. */
export type GroupSave<G> = { ok: true; group: G } | { ok: false; reason: "name_taken" };
export type RoomGroupSave = GroupSave<RoomGroup>;

/** The user's room groups for point 1 (#25, #19). Names arrive trimmed, 1–100 characters; 1–200 rooms. */
export interface RoomGroups {
  /** The user's own room groups, in any order. */
  list(): Promise<RoomGroup[]>;
  /** Saves a new group, also "save under a new name". */
  create(name: string, roomCodes: string[]): Promise<RoomGroupSave>;
  /** Renames and reorders one of the user's groups; its id stays. */
  update(id: string, name: string, roomCodes: string[]): Promise<RoomGroupSave>;
}

/** How often an event type has been used (`event_type_popularity()`, data model 4.4). */
export type EventTypeUse = { eventType: string; useCount: number };

/** Event types for point 1.1, most used first (#25, #40). */
export interface EventTypes {
  popular(): Promise<EventTypeUse[]>;
}

/** A course of a curriculum (data model 5.2). */
export type Course = { code: string; name: string };

/** A curriculum in one study year, as a search and a saved group keep it (data model 5.2, #32). */
export type Curriculum = {
  /** The ASIO group code, such as "IFIFB-1": one curriculum in one study year (UI-1, decision in #32). */
  asioId: string;
  university: string;
  building: string;
  institute: string;
  degreeLevel: string;
  programme: string;
  specialisation?: string;
  /** The chosen courses; absent or empty: the whole curriculum. */
  courses?: Course[];
};

/** A group in the ASIO catalogue, as the "Õppetöö ja üritused" page lists it. */
export type AsioGroup = Omit<Curriculum, "courses"> & {
  /** ASIO's name of the group, such as "Informaatika 1.õ.-a.". */
  name: string;
  /** The ASIO code of its curriculum, such as "IFIFB", which the page lists the groups under. */
  programmeCode: string;
  /** All courses of the group, to choose from. */
  courses: Course[];
};

/** The curriculum catalogue for point 1.3, read from ASIO (#30, #21). */
export interface Curricula {
  /** Every group; the degree levels appear in the order of the first group of each. */
  list(): Promise<AsioGroup[]>;
  /**
   * ASIO's course search by code or name (#48 Decisions: "Typed course search"): at most 50
   * courses, each once, in ASIO's order; case does not matter. Fewer than 3 characters: none.
   * Codes are in ASIO's form (e.g. "IFI6227.DT"), as the search matches them (#23). At most 64
   * characters after spaces are collapsed; the real adapter rejects more. The UI asks about 400 ms
   * after typing stops and ignores answers to older texts (#79 Unconfirmed decisions).
   */
  searchCourses(query: string): Promise<Course[]>;
}

/** One of the user's curriculum groups (`saved_groups` with kind `curriculum`, data model 4.2). */
export type CurriculumGroup = {
  id: string;
  name: string;
  /** In rank order: the first one's classes matter most. */
  curricula: Curriculum[];
};

/** The user's curriculum groups for point 1.3 (#32, #30). Names arrive trimmed, 1–100 characters; 1–200 curricula. */
export interface CurriculumGroups {
  /** The user's own curriculum groups, in any order. */
  list(): Promise<CurriculumGroup[]>;
  /** Saves a new group, also "save under a new name". */
  create(name: string, curricula: Curriculum[]): Promise<GroupSave<CurriculumGroup>>;
  /** Overwrites one of the user's groups; its id stays. */
  update(id: string, name: string, curricula: Curriculum[]): Promise<GroupSave<CurriculumGroup>>;
}

/** Everything one search needs (`searches`, data model 4.3). */
export type SearchInput = {
  name: string | null;
  eventType: string;
  durationMinutes: number;
  attendees: number | null;
  /** Room codes in rank order: the first is the most preferred (`room_items`). */
  roomCodes: string[];
  /** The saved group the rooms were copied from (`source_room_group_id`). */
  roomGroupId: string | null;
  /** Only the weights that differ from the defaults; a missing class means the default (data model 5.3). */
  complexityWeights: Partial<Record<Complexity, number>>;
  timeWindows: TimeWindows;
  /** The curricula whose classes the event should not overlap, in rank order; null when not used (`curricula`). */
  curricula: Curriculum[] | null;
  /** The saved group they were copied from (`source_curriculum_group_id`). */
  curriculumGroupId: string | null;
  /** The name of the CSV file whose times are sent, null without one (`csv_filename`). */
  csvFilename: string | null;
};

/** The best time and room of a search. */
export type Best = { roomCode: string; start: UtcInstant; end: UtcInstant; score: number };

/** The answer of the matching (`searches.result`, data model 5.5). */
export type SearchResult = {
  /** Null when no time and room fit. */
  best: Best | null;
  /** The search's curricula, or one of their courses, whose classes overlap the best time. */
  unsuitableGroups: { curriculum: Curriculum; course?: Course; conflicts: Interval[] }[];
  warnings: "next_semester"[];
  /** When the best time and room were checked again in ASIO; null when nothing fits or it is not known. */
  checkedAt: UtcInstant | null;
};

/** ASIO page loads a search may take: `min` and `max` before the budget caps them, so `max` may exceed `budget`. */
export type FetchEstimate = { min: number; max: number; budget: number };

/** What a search may ask of ASIO, to show and check before it is sent (#21 Decisions, #23, #50). */
export interface SearchLimits {
  /** For this many curricula (ASIO groups) and rooms in these candidate times. Synchronous: no request. */
  fetches(input: { curricula: number; rooms: number; windows: TimeWindows }): FetchEstimate;
}

/** Where a search is (`searches.status`, `result` and `error`, data model 4.3). */
export type SearchStatus =
  | { status: "pending" | "running" }
  | { status: "done"; result: SearchResult }
  | { status: "failed"; error: string };

/** Running a search and reading its answer, for points 2 and 3 (#27, #23). */
export interface Searches {
  /** Saves the search and starts the matching; resolves with the search's id. */
  start(input: SearchInput): Promise<string>;
  /** The search's status now. Rejects for an id the user has no search with. */
  status(id: string): Promise<SearchStatus>;
}

/** A row of a CSV file that cannot be used: its number in the file, 1 being the header, and why. */
export type CsvRowError = { row: number; message: string };

/** The backend's answer about a CSV file (UI-8): its time windows, or the rows that cannot be used. */
export type CsvCheck =
  | { ok: true; rows: number; timeWindows: TimeWindows }
  | { ok: false; errors: CsvRowError[] };

/** Checking a CSV file of candidate times before the search, for point 1.4 (#33, #31). */
export interface CsvFiles {
  /**
   * Reads the file, whose bytes the backend decodes: its time windows are periods with source
   * "csv". Rejects if the file could not be checked at all.
   */
  check(file: File): Promise<CsvCheck>;
}

export type Backend = {
  semester: Semester;
  rooms: Rooms;
  roomSync: RoomSync;
  roomGroups: RoomGroups;
  eventTypes: EventTypes;
  searches: Searches;
  searchLimits: SearchLimits;
  curricula: Curricula;
  curriculumGroups: CurriculumGroups;
  csvFiles: CsvFiles;
};
