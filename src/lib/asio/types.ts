/**
 * The ASIO port (#21): what the search (#23) asks of ASIO. Server code only;
 * nothing here imports from `src/app/` or `src/lib/matching/`.
 *
 * Weeks are Tallinn-local Monday–Sunday, keyed by the Monday's date, because
 * that is how ASIO selects them. Every returned time is UTC.
 */
import type { LocalDate, UtcInstant } from "./tallinn";

export type { LocalDate, UtcInstant };

/** A timetable ASIO shows one week of at a time. */
export type AsioResource =
  | { kind: "room"; id: string } // the numeric ASIO room id (`ctila`)
  | { kind: "group"; id: string }; // a student group code (`cluokka`), e.g. "DEMO-1"

/** One booking in a resource's week. */
export type AsioBooking = {
  /** ASIO's booking id (`varaus`); one booking never spans two days. */
  id: string;
  start: UtcInstant;
  end: UtcInstant;
  /**
   * Every course code in the booking, e.g. ["DEM6001.DT"], in page order and
   * without repeats: a shared lecture may list several, and a booking that is
   * not a class lists none (#21 Decisions: "assume both are possible").
   */
  courses: string[];
};

/** A room in ASIO's room list. */
export type AsioRoom = {
  id: string;
  /** The room code shown to users, e.g. "DEMO-406". */
  code: string;
  /** Seats, or null when ASIO gives none (#49). */
  capacity: number | null;
  /** ASIO's "*": usage restrictions apply ("kehtivad kasutuspiirangud"). */
  restricted: boolean;
  /**
   * ASIO's room class ("ARV", "AUD31-40", #68): null when the class pages list the room under
   * none; absent when they were not all read, so the room keeps its previous class.
   */
  asioClass?: string | null;
};

export interface AsioPort {
  /**
   * The bookings of a resource in the Tallinn week starting on `monday`.
   * `fresh` skips the shared cache, for the final check (#23).
   */
  week(resource: AsioResource, monday: LocalDate, options?: { fresh?: boolean }): Promise<AsioBooking[]>;
  /** Every physical room; online ("e-õpe …", Moodle) and cancelled-event pseudo-rooms are left out. */
  rooms(): Promise<AsioRoom[]>;
}

export type AsioErrorKind =
  | "http" // ASIO answered with an error status
  | "network" // no answer, or it timed out
  | "layout" // the page no longer looks the way the parser expects
  | "relay" // the ASIO relay (#107) is set up wrongly: missing secret, or the relay refused it
  | "budget" // the search used up its request budget
  | "deadline"; // the search ran out of time

export class AsioError extends Error {
  constructor(
    readonly kind: AsioErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "AsioError";
  }
}
