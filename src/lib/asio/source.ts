/**
 * The per-search ASIO adapter (#21): it puts a request budget and a deadline
 * in front of the (cached) page loads, and loads each week at most once per
 * search (plus once fresh).
 *
 * The budget sits above the cache because cache hits count too (#21
 * Decisions: "Count hits too"). Which weeks to ask for, and the final check,
 * belong to the search (#23).
 */
import { isMonday, type LocalDate } from "./tallinn";
import { AsioError, type AsioBooking, type AsioPort, type AsioResource, type AsioRoom } from "./types";

/**
 * The budget is Claude's choice (#21 Unconfirmed decisions). The times fit
 * Vercel's 300 s function limit (#23 Decisions: "Use Vercel's 300 s"), with
 * room after the check for CP-SAT's 15 s and the database write ("Tighten +
 * stuck rule"). They count from `startedAt`, the request's start.
 */
export const SEARCH_DEFAULTS = {
  /** (resource, week) loads per search, cache hits and check re-fetches included. */
  budget: 150,
  /** No new search load starts after this many milliseconds. */
  deadlineMs: 240_000,
  /** The final check's fresh loads may start until this many milliseconds. */
  checkDeadlineMs: 250_000,
};

/** Where the pages come from: the shared cache, or ASIO directly when `fresh`. */
export type WeekLoader = (resource: AsioResource, monday: LocalDate, fresh: boolean) => Promise<AsioBooking[]>;

export type AsioSearchSource = AsioPort & {
  /** Loads counted against the budget so far. */
  readonly used: number;
};

export function createSearchSource(
  load: { week: WeekLoader; rooms: () => Promise<AsioRoom[]> },
  options: Partial<typeof SEARCH_DEFAULTS & { now: () => number; startedAt: number }> = {},
): AsioSearchSource {
  const { budget, deadlineMs, checkDeadlineMs, now } = { ...SEARCH_DEFAULTS, now: Date.now, ...options };
  const started = options.startedAt ?? now();
  const loaded = new Map<string, Promise<AsioBooking[]>>();
  let used = 0;
  let roomList: Promise<AsioRoom[]> | undefined;

  return {
    get used() {
      return used;
    },

    week(resource, monday, { fresh = false } = {}) {
      if (!isMonday(monday)) {
        return Promise.reject(new RangeError(`An ASIO week starts on a Monday, not ${monday}`));
      }
      const base = `${resource.kind}:${resource.id}:${monday}`;
      const key = `${base}:${fresh ? "fresh" : "any"}`;
      // A week loaded fresh is never loaded again in the same search (#23), and
      // it also answers a later request that does not need it fresh.
      const known = loaded.get(`${base}:fresh`) ?? loaded.get(key);
      if (known) return known;

      if (used >= budget) {
        return Promise.reject(new AsioError("budget", `The search needs more than ${budget} ASIO pages`));
      }
      // A fresh load is the final check, which may run after the search's own reads stop.
      if (now() - started >= (fresh ? checkDeadlineMs : deadlineMs)) {
        return Promise.reject(new AsioError("deadline", "The search ran out of time while reading ASIO"));
      }
      used++;
      const promise = load.week(resource, monday, fresh);
      loaded.set(key, promise);
      return promise;
    },

    // The room list is not a (resource, week) load, so it is not counted; it
    // is loaded once per search and, like a week, never after the deadline.
    rooms() {
      if (!roomList) {
        if (now() - started >= deadlineMs) {
          return Promise.reject(new AsioError("deadline", "The search ran out of time while reading ASIO"));
        }
        roomList = load.rooms();
      }
      return roomList;
    },
  };
}
