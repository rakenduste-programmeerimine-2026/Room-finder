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

/** Constants are Claude's choices, open to change (#21 Unconfirmed decisions). */
export const SEARCH_DEFAULTS = {
  /** (resource, week) loads per search, cache hits and check re-fetches included. */
  budget: 150,
  /** No new load starts after this many milliseconds. */
  deadlineMs: 72_000,
};

/** Where the pages come from: the shared cache, or ASIO directly when `fresh`. */
export type WeekLoader = (resource: AsioResource, monday: LocalDate, fresh: boolean) => Promise<AsioBooking[]>;

export type AsioSearchSource = AsioPort & {
  /** Loads counted against the budget so far. */
  readonly used: number;
};

export function createSearchSource(
  load: { week: WeekLoader; rooms: () => Promise<AsioRoom[]> },
  options: Partial<typeof SEARCH_DEFAULTS & { now: () => number }> = {},
): AsioSearchSource {
  const { budget, deadlineMs, now } = { ...SEARCH_DEFAULTS, now: Date.now, ...options };
  const started = now();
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
      if (now() - started >= deadlineMs) {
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
