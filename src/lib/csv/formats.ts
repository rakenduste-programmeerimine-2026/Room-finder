/**
 * The CSV formats for candidate times (#31). The header decides the format; to
 * add one, describe its columns and how a row becomes a period, a day and a
 * range (#31 Decisions: "accept both and make it possible to add more later if
 * needed"). Times are UTC only (#31 Decisions: "UTC only").
 */
import { tallinnDayAt } from "./tallinn-day";

/** A UTC interval in milliseconds. */
export type Span = { start: number; end: number };

/** What one row says: its range, the day it belongs to and its period (null = one period for the whole file). */
export type CsvRow = { period: Span | null; day: Span; range: Span };

export type CsvFormat = {
  /** Column → accepted header names, in lower case (English first). */
  columns: Record<string, readonly string[]>;
  /** A row's fields by column → the row, or an Estonian reason it cannot be used. */
  read(fields: Record<string, string>): CsvRow | string;
};

/** Midnight UTC of a real calendar date from 2000 to 2099 (as the UI), or a reason. */
function dateMs(text: string): number | string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return `kuupäev „${text}“ ei ole kujul AAAA-KK-PP`;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  const real = check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
  if (!real) return `kuupäeva ${text} ei ole kalendris`;
  return year >= 2000 && year <= 2099 ? ms : "kuupäev peab olema aastatel 2000–2099";
}

/** Milliseconds after UTC midnight of "HH:MM:SSZ" or "HH:MMZ" (24:00 only as an end), or a reason. */
function timeMs(text: string, isEnd: boolean): number | string {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?(Z?)$/i.exec(text);
  if (!match) return `aeg „${text}“ ei ole kujul TT:MM:SSZ`;
  if (!match[4]) return `aeg „${text}“ peab olema UTC-s, lõpus Z (näiteks 08:00:00Z)`;
  const [h, m, s] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  const midnightEnd = isEnd && h === 24 && m === 0 && s === 0;
  if (!midnightEnd && (h > 23 || m > 59 || s > 59)) return `aega „${text}“ ei ole olemas`;
  return ((h * 60 + m) * 60 + s) * 1000;
}

/** "YYYY-MM-DDTHH:MM:SSZ" (seconds optional, T or a space) → ms, or a reason. */
function instantMs(text: string): number | string {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?Z?)$/i.exec(text);
  if (!match) return `aeg „${text}“ ei ole kujul 2026-12-08T08:00:00Z`;
  const date = dateMs(match[1]);
  if (typeof date === "string") return date;
  const time = timeMs(match[2], false);
  return typeof time === "string" ? time : date + time;
}

/** Two fields as an interval whose end is after its start, or a reason naming the level. */
function span(start: string, end: string, level: string): Span | string {
  const [from, to] = [instantMs(start), instantMs(end)];
  if (typeof from === "string" || typeof to === "string") {
    return [from, to].filter((part) => typeof part === "string").join("; ");
  }
  if (to < from) return `${level} lõpp on enne algust`;
  return to === from ? `${level} lõpp peab olema hiljem kui algus` : { start: from, end: to };
}

const inside = (child: Span, parent: Span) => parent.start <= child.start && child.end <= parent.end;

/**
 * One range per row: a UTC date and two UTC times. The day is the Tallinn day the range starts in
 * (data model 5.4), and all days form one period.
 */
export const RANGES: CsvFormat = {
  columns: { date: ["date", "kuupäev"], start: ["start", "algus"], end: ["end", "lõpp"] },
  read({ date, start, end }) {
    const day = dateMs(date);
    if (typeof day === "string") return day;
    const [from, to] = [timeMs(start, false), timeMs(end, true)];
    if (typeof from === "string" || typeof to === "string") {
      return [from, to].filter((part) => typeof part === "string").join("; ");
    }
    const range = { start: day + from, end: day + to };
    if (range.end <= range.start) return range.end < range.start ? "lõpp on enne algust" : "lõpp peab olema hiljem kui algus";
    const local = tallinnDayAt(range.start);
    if (range.end > local.end) return "vahemik ulatub üle Tallinna südaöö; jaga see kaheks reaks";
    return { period: null, day: local, range };
  },
};

/**
 * Three nested levels, one range per row with its day and period repeated (#31 Decisions:
 * "Parents repeated per row (Recommended)"). Each level must lie inside the one above it
 * (end points included); a day may be any interval (#31 Decisions: "Any interval").
 */
export const NESTED: CsvFormat = {
  columns: {
    periodStart: ["period_start", "perioodi_algus"],
    periodEnd: ["period_end", "perioodi_lõpp"],
    dayStart: ["day_start", "päeva_algus"],
    dayEnd: ["day_end", "päeva_lõpp"],
    rangeStart: ["range_start", "vahemiku_algus"],
    rangeEnd: ["range_end", "vahemiku_lõpp"],
  },
  read(fields) {
    const period = span(fields.periodStart, fields.periodEnd, "perioodi");
    const day = span(fields.dayStart, fields.dayEnd, "päeva");
    const range = span(fields.rangeStart, fields.rangeEnd, "vahemiku");
    const problems = [period, day, range].filter((part) => typeof part === "string");
    if (problems.length > 0) return problems.join("; ");
    const [p, d, r] = [period, day, range] as Span[];
    if (!inside(d, p)) return "päev ei mahu perioodi sisse";
    if (!inside(r, d)) return "vahemik ei mahu päeva sisse";
    return { period: p, day: d, range: r };
  },
};

/** Every format the check accepts, tried in this order against the header. */
export const FORMATS: readonly CsvFormat[] = [RANGES, NESTED];
