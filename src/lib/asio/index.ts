/**
 * The ASIO adapter's entry point for the search (#23): one source per search,
 * on top of Vercel's shared Runtime Cache (#21 Decisions: "Vercel remote
 * cache"). Only parsed plain objects are cached, never HTML; nothing is
 * stored in the database.
 *
 * Kept thin: Vitest does not run "use cache", so the logic lives in the
 * modules this file composes, and they are tested on their own.
 */
import { cacheLife } from "next/cache";
import { createPageFetcher, roomListUrl, weekUrl } from "./http";
import { parseRoomList, parseWeek } from "./parse";
import { createSearchSource, type AsioSearchSource } from "./source";
import type { LocalDate } from "./tallinn";
import type { AsioBooking, AsioResource, AsioRoom } from "./types";

export type { AsioBooking, AsioPort, AsioResource, AsioRoom } from "./types";
export { AsioError } from "./types";
export { asioWeeksCovering } from "./tallinn";
export type { AsioSearchSource };

/** Shared by every search in this instance, so ASIO sees at most 2 requests from it. */
const fetchPage = createPageFetcher();

async function loadWeek(resource: AsioResource, monday: LocalDate): Promise<AsioBooking[]> {
  return parseWeek(await fetchPage(weekUrl(resource, monday)), monday);
}

/** A thrown error is not a return value, so failures are not cached. */
async function cachedWeek(resource: AsioResource, monday: LocalDate): Promise<AsioBooking[]> {
  "use cache: remote";
  cacheLife({ stale: 600, revalidate: 600, expire: 600 }); // about 10 min (#21 Unconfirmed)
  return loadWeek(resource, monday);
}

async function cachedRooms(): Promise<AsioRoom[]> {
  "use cache: remote";
  cacheLife("hours"); // the room list rarely changes
  return parseRoomList(await fetchPage(roomListUrl()));
}

/** A new ASIO source with its own budget and deadline; create one per search. */
export function createAsioSearch(): AsioSearchSource {
  return createSearchSource({
    week: (resource, monday, fresh) => (fresh ? loadWeek(resource, monday) : cachedWeek(resource, monday)),
    rooms: cachedRooms,
  });
}
