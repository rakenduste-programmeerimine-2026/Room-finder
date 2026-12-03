/**
 * The real `SearchLimits` adapter (#50): the backend's own estimate, `estimateFetches` and the
 * budget of `SEARCH_LIMITS` (#23), and its week rule, `asioWeeksCovering`. They are pure
 * functions, so the stub backend uses this adapter too and no request is made.
 */
import { asioWeeksCovering } from "@/lib/asio/tallinn";
import { estimateFetches, SEARCH_LIMITS } from "@/lib/search/search";
import type { SearchLimits } from "./ports";

export function createSearchLimitsAdapter(): SearchLimits {
  return {
    fetches({ curricula, rooms, windows }) {
      const weeks = new Set(windows.flatMap((period) => period.days.flatMap((day) => asioWeeksCovering(day.start, day.end))));
      // Uncapped, so the UI can tell a search that may run out of budget (#50).
      const { min, max } = estimateFetches({ groups: curricula, rooms, weeks: weeks.size }, Infinity);
      return { min, max, budget: SEARCH_LIMITS.budget };
    },
  };
}
