/**
 * When the next-semester warning starts (#20): from this instant on, a room
 * booking may be lost to teaching, because curriculum planners have priority
 * for teaching rooms ("Juhul kui küsitakse andmeid järgmisel poolaastal
 * toimuvate tundide kohta lisa hoiatus", #20).
 *
 * #20 Decisions: an admin sets the date ("Admin sets a date"), the warning
 * applies from that day ("Warning from that day"); without a valid admin date,
 * a semester is safe from 2 months before it starts ("no warn untill 2 months
 * before"). Tallinn dates go through the ASIO adapter's converter ("Reuse
 * asio/tallinn.ts"), so this module does no time-zone math of its own.
 */
import { tallinnDateOf, tallinnToUtc, type LocalDate, type UtcInstant } from "@/lib/asio/tallinn";

export const SEMESTER_RULES = {
  /** First days of the semesters, Tallinn dates ("MM-DD"): spring and autumn. */
  firstDays: ["02-01", "09-01"],
  /** A semester is safe from this many months before it starts (#20 Unconfirmed decisions). */
  safeMonthsBefore: 2,
} as const;

/** Where the admin's date is kept: the first Tallinn day that gets the warning, or null when not set. */
export interface SafeUntilSetting {
  read(): Promise<UtcInstant | null>;
}

/** No stored date: the fallback rule always applies (tests, and builds without Supabase settings). */
export const unsetSafeUntil: SafeUntilSetting = { read: async () => null };

/**
 * Whether an admin may store `at` (#82, #102): the UTC instant of a Tallinn midnight whose day is
 * after today's Tallinn day. Null (clearing the date) is always allowed.
 */
export function isValidSafeUntil(at: unknown, now: UtcInstant): at is UtcInstant | null {
  if (at === null) return true;
  if (typeof at !== "string" || Number.isNaN(Date.parse(at))) return false;
  const day = tallinnDateOf(at);
  return tallinnToUtc(day, 0) === at && day > tallinnDateOf(now);
}

function midnight(date: LocalDate): UtcInstant {
  const instant = tallinnToUtc(date, 0);
  if (instant === null) throw new RangeError(`Not a calendar date: ${date}`);
  return instant;
}

/** The same day of the month, `months` earlier. Only used with the 1st, so every result exists. */
function monthsBefore(date: LocalDate, months: number): LocalDate {
  const [year, month, day] = date.split("-").map(Number);
  const index = year * 12 + (month - 1) - months;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}-${pad(day)}`;
}

/**
 * The instant from which requested times get the warning: the admin's date
 * (as the Tallinn midnight of its day) while it is still ahead of `now`,
 * otherwise the start of the first semester that is not yet safe.
 */
export function warnFrom(now: UtcInstant, adminDate: UtcInstant | null): UtcInstant {
  const at = Date.parse(now);
  if (Number.isNaN(at)) throw new RangeError(`Not a UTC instant: ${now}`);
  if (adminDate !== null) {
    const day = midnight(tallinnDateOf(adminDate));
    if (Date.parse(day) > at) return day;
  }
  const year = Number(tallinnDateOf(now).slice(0, 4));
  for (let y = year; ; y++) {
    for (const firstDay of SEMESTER_RULES.firstDays) {
      const start = `${y}-${firstDay}`;
      if (Date.parse(midnight(monthsBefore(start, SEMESTER_RULES.safeMonthsBefore))) > at) return midnight(start);
    }
  }
}

/** `warnFrom` with the admin's date read from its storage. */
export async function nextWarnFrom(setting: SafeUntilSetting, now: UtcInstant): Promise<UtcInstant> {
  return warnFrom(now, await setting.read());
}
