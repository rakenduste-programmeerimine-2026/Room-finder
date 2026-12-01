/**
 * The curriculum catalogue and the course search on Vercel's shared Runtime
 * Cache (#48), like the search's ASIO source (#21). Only parsed objects are
 * cached, never HTML; a thrown error is not cached. Kept thin: Vitest does not
 * run "use cache", so the logic lives in `catalogue.ts` and is tested there.
 */
import { cacheLife } from "next/cache";
import {
  COURSE_SEARCH,
  DEGREE_TABS,
  catalogueTabUrl,
  courseSearchUrl,
  encodeCp1252,
  loadCatalogue,
  parseCatalogueTab,
  parseCourseSearch,
  yymmdd,
  type CatalogueGroup,
} from "./catalogue";
import { createPageFetcher } from "./http";
import { addDays, asioWeeksCovering } from "./tallinn";

/**
 * Its own fetcher, one request at a time, so typing in the course search never
 * waits behind a running search's pages (performance analysis, 2026-12-01).
 */
const fetchPage = createPageFetcher({ concurrency: 1, timeoutMs: 8_000, maxRetryAfterMs: 2_000 });

/** One tab in one week; refreshed daily, dropped after a week (#48 Unconfirmed decisions). */
async function cachedTab(jagu: number, monday: string): Promise<CatalogueGroup[]> {
  "use cache: remote";
  cacheLife({ stale: 3_600, revalidate: 86_400, expire: 604_800 });
  const tab = DEGREE_TABS.find((t) => t.jagu === jagu)!;
  return parseCatalogueTab(await fetchPage(catalogueTabUrl(jagu, yymmdd(monday), yymmdd(addDays(monday, 6)))), tab.degreeLevel);
}

/** Every group of the degree-level tabs, as ASIO shows them in the current Tallinn week. */
export function catalogueGroups(now: Date = new Date()): Promise<CatalogueGroup[]> {
  const instant = now.toISOString().slice(0, 19) + "Z";
  const [monday] = asioWeeksCovering(instant, new Date(now.getTime() + 1_000).toISOString().slice(0, 19) + "Z");
  return loadCatalogue((tab) => cachedTab(tab.jagu, monday));
}

/** ASIO's course search for a query's `key` from `prepareCourseQuery` (the cache key); at most 50, in ASIO's order. */
export async function searchCourses(key: string): Promise<{ code: string; name: string }[]> {
  "use cache: remote";
  cacheLife({ stale: 3_600, revalidate: 86_400, expire: 86_400 });
  const encoded = encodeCp1252(key);
  if (encoded === null) throw new Error("The query has a character ASIO cannot search for");
  return parseCourseSearch(await fetchPage(courseSearchUrl(encoded))).slice(0, COURSE_SEARCH.maxResults);
}
