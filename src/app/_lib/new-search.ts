/**
 * The header's logo, title and "Uus otsing" ask the search journey for an empty form (#122).
 * The app has one address, so a link from `/` to `/` alone would not reset the journey's state.
 */
export const NEW_SEARCH_EVENT = "ruumileidja:new-search";

export function requestNewSearch(): void {
  window.dispatchEvent(new Event(NEW_SEARCH_EVENT));
}
