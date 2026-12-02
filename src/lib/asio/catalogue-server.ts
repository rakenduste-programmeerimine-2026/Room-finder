/**
 * The curriculum catalogue and the course search on Vercel's shared Runtime
 * Cache (#48), like the search's ASIO source (#21). Only parsed objects are
 * cached, never HTML; a thrown error is not cached. Kept thin: Vitest does not
 * run "use cache", so the logic lives in `catalogue.ts` and is tested there.
 */
import { cacheLife, cacheTag, updateTag } from "next/cache";
import {
  COURSE_SEARCH,
  DEGREE_TABS,
  catalogueEdition,
  catalogueTabUrl,
  courseSearchUrl,
  encodeCp1252,
  loadCatalogue,
  mondayOfMonth,
  parseCatalogueTab,
  parseCourseSearch,
  yymmdd,
  type CatalogueGroup,
} from "./catalogue";
import { createPageFetcher } from "./http";
import { addDays } from "./tallinn";

/**
 * Its own fetcher, one request at a time, so typing in the course search never
 * waits behind a running search's pages (performance analysis, 2026-12-01).
 */
const fetchPage = createPageFetcher({ concurrency: 1, timeoutMs: 8_000, maxRetryAfterMs: 2_000 });

export const CATALOGUE_TAG = "asio-catalogue";
const DAY = 86_400;

/**
 * One tab in one Tallinn month (`catalogueEdition`): a new month, and so each semester start,
 * reads it again; within the month it stays unless refreshed (#48, following #54's rules).
 */
async function cachedTab(jagu: number, month: string): Promise<CatalogueGroup[]> {
  "use cache: remote";
  cacheTag(CATALOGUE_TAG);
  cacheLife({ stale: 3_600, revalidate: 32 * DAY, expire: 32 * DAY });
  const tab = DEGREE_TABS.find((t) => t.jagu === jagu)!;
  const monday = mondayOfMonth(month);
  return parseCatalogueTab(await fetchPage(catalogueTabUrl(jagu, yymmdd(monday), yymmdd(addDays(monday, 6)))), tab.degreeLevel);
}

/** Every group of the degree-level tabs, from this Tallinn month's catalogue. */
export function catalogueGroups(now: Date = new Date()): Promise<CatalogueGroup[]> {
  const { month } = catalogueEdition(now.toISOString().slice(0, 19) + "Z");
  return loadCatalogue((tab) => cachedTab(tab.jagu, month));
}

/**
 * The manual refresh: the next read fetches the catalogue again. Server Actions only. It shares
 * the room list's refresh and its 24 h gate for everyone (#54 Decisions: "24 h since last sync
 * (Recommended)"): the room-list refresh (`refreshRoomList`, #54) calls this after a refresh that
 * passed the gate and succeeded.
 */
export function refreshCatalogue(): void {
  updateTag(CATALOGUE_TAG);
}

/** ASIO's course search for a query's `key` from `prepareCourseQuery` (the cache key); at most 50, in ASIO's order. */
export async function searchCourses(key: string): Promise<{ code: string; name: string }[]> {
  "use cache: remote";
  cacheLife({ stale: 3_600, revalidate: 86_400, expire: 86_400 });
  const encoded = encodeCp1252(key);
  if (encoded === null) throw new Error("The query has a character ASIO cannot search for");
  return parseCourseSearch(await fetchPage(courseSearchUrl(encoded))).slice(0, COURSE_SEARCH.maxResults);
}
