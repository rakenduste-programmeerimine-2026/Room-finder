/**
 * ASIO's curriculum catalogue (#48): the groups on the degree-level tabs of
 * "Õppetöö ja üritused" and ASIO's course search. Pure: URLs and parsing only.
 */
import { ASIO_BASE } from "./http";
import { asioWeeksCovering, tallinnDateOf, tallinnToUtc } from "./tallinn";
import { AsioError } from "./types";

/** The degree-level tabs (`jagu`) and ASIO's own labels for them (seen 2026-12-01). */
export const DEGREE_TABS = [
  { jagu: 4, degreeLevel: "Bakalaureuse ja integr.õpe" },
  { jagu: 5, degreeLevel: "Magistriõpe" },
  { jagu: 6, degreeLevel: "Doktoriõpe" },
  { jagu: 7, degreeLevel: "Rakenduskõrgharidusõpe" },
] as const;

/** One tab; `monday` ("YYMMDD") is the week ASIO shows, the current one. */
export const catalogueTabUrl = (jagu: number, monday: string, sunday: string) =>
  `${ASIO_BASE}?kt=lk&av=${monday}${sunday}${monday}&guest=intranet%2Ftu&lang=est&jagu=${jagu}`;

/** Windows-1252 bytes outside Latin-1 that Estonian needs. */
const CP1252_EXTRA: Record<string, number> = { "Š": 0x8a, "š": 0x9a, "Ž": 0x8e, "ž": 0x9e };

/**
 * A query as ASIO's search wants it: percent-encoded Windows-1252 bytes (measured
 * 2026-12-01: "õpetaja" as UTF-8 found nothing, as Windows-1252 79 courses). Null
 * when a character has no Windows-1252 byte.
 */
export function encodeCp1252(text: string): string | null {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code < 0x80) out += encodeURIComponent(char);
    else if (code >= 0xa0 && code <= 0xff) out += `%${code.toString(16).toUpperCase()}`;
    else if (CP1252_EXTRA[char] !== undefined) out += `%${CP1252_EXTRA[char].toString(16).toUpperCase()}`;
    else return null;
  }
  return out;
}

/** ASIO's course search by code and name together ("mõlematest"); `encoded` comes from encodeCp1252. Case does not matter. */
export const courseSearchUrl = (encoded: string) =>
  `${ASIO_BASE}?kt=co&guest=intranet%2Ftu&lang=est&subpick=mix&subhunt=${encoded}&subsearch=Otsi`;

/** A group as the catalogue lists it. */
export type CatalogueGroup = {
  /** ASIO's group code, such as "IFIFB-1" or "HILAB_hiina-1". */
  code: string;
  /** ASIO's name, such as "Aasia uuringud (Hiina uuringud) 1. õ.-a.". */
  name: string;
  /** The curriculum's code: the group code without its study year and specialisation, such as "HILAB". */
  programmeCode: string;
  /** The curriculum's name without the specialisation and the study year, such as "Aasia uuringud". */
  programme: string;
  /** The specialisation in brackets, such as "Hiina uuringud", if any. */
  specialisation?: string;
  degreeLevel: string;
};

const ROW = /name="clk\[\]" value="([^"]+)"\s*>\s*<a [^>]*title="([^"]*)"/g;
const ENTITIES: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ",
  auml: "ä", Auml: "Ä", ouml: "ö", Ouml: "Ö", uuml: "ü", Uuml: "Ü", otilde: "õ", Otilde: "Õ",
  scaron: "š", Scaron: "Š", zcaron: "ž", Zcaron: "Ž",
};

/**
 * ASIO's entities in names (library audit, #48: a small strict table). An
 * unknown one fails the page rather than leaving garbled text.
 */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") return String.fromCodePoint(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    const letter = ENTITIES[name];
    if (letter === undefined) throw new AsioError("layout", `Unexpected ASIO page: unknown entity ${whole}`);
    return letter;
  });
}

const STUDY_YEAR = /\s*\d+\.\s*õ\.\s*-\s*a\.?\s*$/;
const SPECIALISATION = /^(.*\S)\s*\(([^()]+)\)$/;

/** The database's limits for a saved curriculum (data model 5.2): a longer code is left out, a longer text shortened. */
export const LIMITS = { code: 64, text: 200 };
const fit = (text: string) => ([...text].length > LIMITS.text ? [...text].slice(0, LIMITS.text).join("").trimEnd() : text);
const fitsCode = (code: string) => [...code].length <= LIMITS.code;

/**
 * Every group of one degree-level tab, each once, in page order: every group
 * ASIO lists there, parents and cross-programme groups included (#48 Decisions:
 * "Everything ASIO lists"). A tab with no groups is fine if it is a catalogue page.
 */
export function parseCatalogueTab(html: string, degreeLevel: string): CatalogueGroup[] {
  if (!/name="clk\[\]"|kt=lk/.test(html)) throw new AsioError("layout", "Unexpected ASIO page: not a catalogue tab");
  const groups = new Map<string, CatalogueGroup>();
  for (const [, rawCode, title] of html.matchAll(ROW)) {
    const code = rawCode.trim();
    if (!code || groups.has(code) || !fitsCode(code)) continue;
    const decoded = decodeEntities(title);
    const name = (decoded.startsWith(`${code} `) ? decoded.slice(code.length + 1) : decoded).trim() || code;
    const withoutYear = name.replace(STUDY_YEAR, "").trim() || name;
    const special = SPECIALISATION.exec(withoutYear);
    groups.set(code, {
      code,
      name: fit(name),
      programmeCode: code.replace(/-\d+$/, "").replace(/_.*$/, "") || code,
      programme: fit(special ? special[1] : withoutYear),
      ...(special ? { specialisation: fit(special[2].trim()) } : {}),
      degreeLevel,
    });
  }
  // Every checkbox is a row: one that could not be read fails the page (#21: never partial data).
  if ((html.match(/name="clk\[\]"/g) ?? []).length !== [...html.matchAll(ROW)].length) {
    throw new AsioError("layout", "Unexpected ASIO page: a catalogue row could not be read");
  }
  return [...groups.values()];
}

const COURSE = /[?&](?:amp;)?ckurssi=([^&"]+)[^"]*"\s*>\s*<strong[^>]*>([^<]+)<\/strong>\s*([^<]*?)\s*<\/a>/g;

/** The courses ASIO's course search found, each code once, in ASIO's order. */
export function parseCourseSearch(html: string): { code: string; name: string }[] {
  if (!/name="subhunt"/.test(html)) throw new AsioError("layout", "Unexpected ASIO page: not the course search");
  const courses = new Map<string, { code: string; name: string }>();
  for (const [, , code, name] of html.matchAll(COURSE)) {
    const c = code.trim();
    if (c && fitsCode(c) && !courses.has(c)) courses.set(c, { code: c, name: fit(decodeEntities(name).replace(/\s+/g, " ").trim() || c) });
  }
  if ((html.match(/ckurssi=/g) ?? []).length !== [...html.matchAll(COURSE)].length) {
    throw new AsioError("layout", "Unexpected ASIO page: a course could not be read");
  }
  return [...courses.values()];
}

const toInstant = (ms: number) => new Date(ms).toISOString().slice(0, 19) + "Z";

/** "2026-11-30" → "261130". */
export const yymmdd = (date: string) => date.slice(2).replaceAll("-", "");

export type DegreeTab = (typeof DEGREE_TABS)[number];

/**
 * Every group of the degree-level tabs, read one tab at a time (each tab can be
 * cached on its own): a code on two tabs is kept from the first.
 */
export async function loadCatalogue(readTab: (tab: DegreeTab) => Promise<CatalogueGroup[]>): Promise<CatalogueGroup[]> {
  const groups = new Map<string, CatalogueGroup>();
  for (const tab of DEGREE_TABS) {
    for (const group of await readTab(tab)) {
      if (!groups.has(group.code)) groups.set(group.code, group);
    }
  }
  if (groups.size === 0) throw new AsioError("layout", "Unexpected ASIO page: no groups on the degree-level tabs");
  return [...groups.values()];
}

/** Constants open to change (#48 Unconfirmed decisions, performance analysis 2026-12-01). */
export const COURSE_SEARCH = { minLength: 3, maxLength: 64, maxResults: 50 };

export type CourseQuery =
  | { ok: true; key: string; encoded: string }
  | { ok: false; reason: "too_short" | "too_long" | "unsupported" };

/**
 * A typed query, normalised (NFC, one space between words). `key` is lower case,
 * since ASIO's search ignores case (measured 2026-12-01: "ifi" and "IFI" found
 * the same 372 courses), so it can key a cache.
 */
export function prepareCourseQuery(raw: string): CourseQuery {
  const text = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if ([...text].length < COURSE_SEARCH.minLength) return { ok: false, reason: "too_short" };
  if ([...text].length > COURSE_SEARCH.maxLength) return { ok: false, reason: "too_long" };
  const key = text.toLocaleLowerCase("et");
  const encoded = encodeCp1252(key);
  return encoded === null ? { ok: false, reason: "unsupported" } : { ok: true, key, encoded };
}

/**
 * Which catalogue a read gets, following the room list's rules (#54 Decisions: "beginning of
 * semester, once a month with the option to request a refresh in the frontend once a day",
 * "Lazy, no scheduler"): one per Tallinn calendar month, read on the first request of the month.
 * Both semester starts (1 September, 1 February) begin a month, so a semester always starts with a
 * fresh catalogue. `monday` is the Tallinn week ASIO is asked for: the week of the month's first
 * day, so the month alone keys the cache.
 */
export function catalogueEdition(instant: string): { month: string; monday: string } {
  const month = tallinnDateOf(instant).slice(0, 7);
  return { month, monday: mondayOfMonth(month) };
}

/** The Monday of the Tallinn week that has the month's first day ("2026-12" → "2026-11-30"). */
export function mondayOfMonth(month: string): string {
  const firstDay = tallinnToUtc(`${month}-01`, 0)!;
  return asioWeeksCovering(firstDay, toInstant(Date.parse(firstDay) + 1_000))[0];
}
