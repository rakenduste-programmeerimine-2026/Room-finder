/**
 * Point 1.4 (#31): a CSV file of candidate times → one `csv` period of
 * `searches.time_windows` (data model 5.4), or the rows that cannot be used.
 * Server code only; the CSV check route answers with it.
 *
 * Format (#31 Decisions: "UTC only", "Excel-friendly (Recommended)"): a header
 * `date,start,end` (or `kuupäev,algus,lõpp`, any order and letter case), then
 * one range per row: a UTC date and two UTC times such as `08:00:00Z` or
 * `08:00Z`; the end may be `24:00Z`. `;` is the separator when the header has
 * one, otherwise `,`. A field may be quoted ("…", with "" for a quote).
 */
import type { TimeWindows } from "@/lib/matching/types";
import { tallinnDayAt, toInstant } from "./tallinn-day";

export type CsvRowError = { row: number; message: string };
export type CsvResult =
  | { ok: true; rows: number; timeWindows: TimeWindows }
  | { ok: false; errors: CsvRowError[] };

/** Data model 5.4 and `is_valid_time_windows()`. */
export const MAX_DAYS = 200;
export const MAX_RANGES_PER_DAY = 200;
/** The UI's limit for the JSON of all time windows (`MAX_JSON_LENGTH`, below the table's 262 144 bytes). */
export const MAX_JSON_LENGTH = 240_000;
/**
 * Bounds on the work for one file (performance analysis, #31). No row cap is needed: reading stops
 * after MAX_ERRORS bad rows, and good rows reach MAX_JSON_LENGTH after about 3 800 ranges.
 */
export const MAX_ERRORS = 50;
const MAX_LINE = 200;

/**
 * JSON.stringify length of the answer's parts, each with the comma before it: every instant is
 * 20 characters, so a period, a day and a range always add the same amount. Checked row by row, so
 * a file too large for a search stops at the row that makes it so.
 */
const JSON_PERIOD = '[{"source":"csv","start":"","end":"","days":[]}]'.length + 40;
const JSON_DAY = ',{"start":"","end":"","ranges":[]}'.length + 40;
const JSON_RANGE = ',{"start":"","end":""}'.length + 40;
const TOO_LARGE = "failis on otsingu jaoks liiga palju aegu; jäta osa ridu välja";

const COLUMNS = { date: ["date", "kuupäev"], start: ["start", "algus"], end: ["end", "lõpp"] } as const;
type Column = keyof typeof COLUMNS;
const HEADER_HELP = "päis peab olema date,start,end (või kuupäev,algus,lõpp)";

/** UTF-8 (a BOM is dropped), or Windows-1257 when the bytes are not valid UTF-8. */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1257").decode(bytes);
  }
}

/** The fields of one line, or null for a quote that is not closed or stray. */
export function splitFields(line: string, separator: string): string[] | null {
  const fields: string[] = [];
  let i = 0;
  for (;;) {
    while (line[i] === " ") i++;
    let field = "";
    if (line[i] === '"') {
      for (i++; ; i++) {
        if (i >= line.length) return null;
        if (line[i] === '"') {
          if (line[i + 1] !== '"') break;
          i++;
        }
        field += line[i];
      }
      i++;
      while (line[i] === " ") i++;
      if (i < line.length && line[i] !== separator) return null;
    } else {
      const next = line.indexOf(separator, i);
      field = line.slice(i, next === -1 ? line.length : next).trim();
      if (field.includes('"')) return null;
      i = next === -1 ? line.length : next;
    }
    fields.push(field);
    if (i >= line.length) return fields;
    i++; // the separator
  }
}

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

/** The column order of a header row, or null when it is not date, start and end once each. */
function readHeader(fields: string[]): Record<Column, number> | null {
  const names = fields.map((field) => field.toLocaleLowerCase("et"));
  if (names.length !== 3) return null;
  const at = (column: Column) => names.findIndex((name) => (COLUMNS[column] as readonly string[]).includes(name));
  const order = { date: at("date"), start: at("start"), end: at("end") };
  return new Set(Object.values(order)).size === 3 && !Object.values(order).includes(-1) ? order : null;
}

/** Reads a decoded CSV file into one `csv` period, or row errors (row 1 is the header). */
export function parseTimeWindowsCsv(text: string): CsvResult {
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  const headerAt = lines.findIndex((line) => line.trim() !== "");
  if (headerAt === -1) return { ok: false, errors: [{ row: 1, message: "fail on tühi" }] };
  const separator = lines[headerAt].includes(";") ? ";" : ",";
  const headerFields = lines[headerAt].length <= MAX_LINE ? splitFields(lines[headerAt], separator) : null;
  const columns = headerFields && readHeader(headerFields);
  if (!columns) return { ok: false, errors: [{ row: headerAt + 1, message: HEADER_HELP }] };

  const errors: CsvRowError[] = [];
  const days = new Map<number, { end: number; ranges: { start: number; end: number }[] }>();
  let rows = 0;
  let jsonLength = JSON_PERIOD;
  for (let i = headerAt + 1; i < lines.length && errors.length < MAX_ERRORS; i++) {
    const line = lines[i];
    if (line.trim() === "") continue;
    const fail = (message: string) => errors.push({ row: i + 1, message });
    rows++;
    if (line.length > MAX_LINE) {
      fail(`rida on pikem kui ${MAX_LINE} märki`);
      continue;
    }
    const fields = splitFields(line, separator);
    if (!fields) {
      fail("jutumärgid on paaritud");
      continue;
    }
    if (fields.length !== 3) {
      fail(`real peab olema 3 välja, on ${fields.length}`);
      continue;
    }
    const date = fields[columns.date];
    const day = dateMs(date);
    if (typeof day === "string") {
      fail(day);
      continue;
    }
    const startTime = timeMs(fields[columns.start], false);
    const endTime = timeMs(fields[columns.end], true);
    if (typeof startTime === "string" || typeof endTime === "string") {
      fail([startTime, endTime].filter((t) => typeof t === "string").join("; "));
      continue;
    }
    const range = { start: day + startTime, end: day + endTime };
    if (range.end <= range.start) {
      fail(range.end < range.start ? "lõpp on enne algust" : "lõpp peab olema hiljem kui algus");
      continue;
    }
    const local = tallinnDayAt(range.start);
    if (range.end > local.end) {
      fail("vahemik ulatub üle Tallinna südaöö; jaga see kaheks reaks");
      continue;
    }
    const found = days.get(local.start);
    if (!found && days.size >= MAX_DAYS) {
      fail(`failis on üle ${MAX_DAYS} erineva päeva`);
      continue;
    }
    if (found && found.ranges.length >= MAX_RANGES_PER_DAY) {
      fail(`ühel päeval on üle ${MAX_RANGES_PER_DAY} vahemiku`);
      continue;
    }
    const longer = jsonLength + JSON_RANGE + (found ? 0 : JSON_DAY);
    if (longer > MAX_JSON_LENGTH) {
      fail(TOO_LARGE);
      break;
    }
    jsonLength = longer;
    if (found) found.ranges.push(range);
    else days.set(local.start, { end: local.end, ranges: [range] });
  }

  if (errors.length > 0) return { ok: false, errors };
  if (rows === 0) return { ok: false, errors: [{ row: headerAt + 1, message: "failis on ainult päis, aegu pole" }] };

  const byTime = (a: { start: number; end: number }, b: { start: number; end: number }) =>
    a.start - b.start || a.end - b.end;
  const interval = (x: { start: number; end: number }) => ({ start: toInstant(x.start), end: toInstant(x.end) });
  const sorted = [...days].map(([start, day]) => ({ start, ...day })).sort(byTime);
  const timeWindows: TimeWindows = [{
    source: "csv",
    start: toInstant(sorted[0].start),
    end: toInstant(sorted.at(-1)!.end),
    days: sorted.map((day) => ({ ...interval(day), ranges: day.ranges.sort(byTime).map(interval) })),
  }];
  return { ok: true, rows, timeWindows };
}
