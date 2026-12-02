/**
 * Point 1.4 (#31): a CSV file of candidate times → `csv` periods of
 * `searches.time_windows` (data model 5.4), or the rows that cannot be used.
 * Server code only; the CSV check route answers with it.
 *
 * The header decides the format (`formats.ts`). Common to all formats (#31
 * Decisions: "Excel-friendly (Recommended)"): `;` is the separator when the
 * header has one, otherwise `,`; header names in English or Estonian, any order
 * and letter case; a field may be quoted ("…", with "" for a quote).
 */
import type { TimeWindows } from "@/lib/matching/types";
import { type CsvFormat, FORMATS, type Span } from "./formats";
import { toInstant } from "./tallinn-day";

export type CsvRowError = { row: number; message: string };
export type CsvResult =
  | { ok: true; rows: number; timeWindows: TimeWindows }
  | { ok: false; errors: CsvRowError[] };

/** Data model 5.4 and `is_valid_time_windows()`. */
export const MAX_PERIODS = 50;
export const MAX_DAYS = 200;
export const MAX_RANGES_PER_DAY = 200;
/** The UI's limit for the JSON of all time windows (`MAX_JSON_LENGTH`, below the table's 262 144 bytes). */
export const MAX_JSON_LENGTH = 240_000;
/**
 * Bounds on the work for one file (performance analysis, #31). No row cap is needed: reading stops
 * after MAX_ERRORS bad rows, and good rows reach MAX_JSON_LENGTH after about 3 800 ranges.
 */
export const MAX_ERRORS = 50;
const MAX_LINE = 300;

/**
 * JSON.stringify length of the answer's parts, each with the comma before it: every instant is
 * 20 characters, so a period, a day and a range always add the same amount. Checked row by row, so
 * a file too large for a search stops at the row that makes it so.
 */
const JSON_PERIOD = ',{"source":"csv","start":"","end":"","days":[]}'.length + 40;
const JSON_DAY = ',{"start":"","end":"","ranges":[]}'.length + 40;
const JSON_RANGE = ',{"start":"","end":""}'.length + 40;
const TOO_LARGE = "failis on otsingu jaoks liiga palju aegu; jäta osa ridu välja";

const HEADER_HELP = `päis peab olema üks neist: ${FORMATS.map((format) =>
  Object.values(format.columns).map((names) => names[0]).join(",")).join(" või ")} (nimed võivad olla ka eesti keeles)`;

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

/** The format whose columns the header names once each, with each column's position, or null. */
function readHeader(fields: string[]): { format: CsvFormat; at: Record<string, number> } | null {
  const names = fields.map((field) => field.toLocaleLowerCase("et"));
  for (const format of FORMATS) {
    const columns = Object.entries(format.columns);
    if (names.length !== columns.length) continue;
    const at = Object.fromEntries(columns.map(([column, aliases]) => [column, names.findIndex((name) => aliases.includes(name))]));
    const positions = Object.values(at);
    if (!positions.includes(-1) && new Set(positions).size === positions.length) return { format, at };
  }
  return null;
}

type Day = Span & { ranges: Span[] };
type Period = { span: Span | null; days: Map<string, Day> };
const key = (s: Span) => `${s.start}/${s.end}`;
const interval = (s: Span) => ({ start: toInstant(s.start), end: toInstant(s.end) });

/** Reads a decoded CSV file into `csv` periods, or row errors (row numbers count every line). */
export function parseTimeWindowsCsv(text: string): CsvResult {
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  const headerAt = lines.findIndex((line) => line.trim() !== "");
  if (headerAt === -1) return { ok: false, errors: [{ row: 1, message: "fail on tühi" }] };
  const separator = lines[headerAt].includes(";") ? ";" : ",";
  const headerFields = lines[headerAt].length <= MAX_LINE ? splitFields(lines[headerAt], separator) : null;
  const header = headerFields && readHeader(headerFields);
  if (!header) return { ok: false, errors: [{ row: headerAt + 1, message: HEADER_HELP }] };
  const columns = Object.entries(header.at);

  const errors: CsvRowError[] = [];
  const periods = new Map<string, Period>();
  let rows = 0;
  let jsonLength = 1; // the closing "]"; the first period's comma stands for the "["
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
    if (fields.length !== columns.length) {
      fail(`real peab olema ${columns.length} välja, on ${fields.length}`);
      continue;
    }
    const row = header.format.read(Object.fromEntries(columns.map(([column, at]) => [column, fields[at]])));
    if (typeof row === "string") {
      fail(row);
      continue;
    }

    const periodKey = row.period ? key(row.period) : "";
    const period = periods.get(periodKey);
    const day = period?.days.get(key(row.day));
    if (!period && periods.size >= MAX_PERIODS) {
      fail(`failis on üle ${MAX_PERIODS} erineva perioodi`);
      continue;
    }
    if (!day && period && period.days.size >= MAX_DAYS) {
      fail(row.period ? `ühes perioodis on üle ${MAX_DAYS} erineva päeva` : `failis on üle ${MAX_DAYS} erineva päeva`);
      continue;
    }
    if (day && day.ranges.length >= MAX_RANGES_PER_DAY) {
      fail(`ühel päeval on üle ${MAX_RANGES_PER_DAY} vahemiku`);
      continue;
    }
    const longer = jsonLength + JSON_RANGE + (day ? 0 : JSON_DAY) + (period ? 0 : JSON_PERIOD);
    if (longer > MAX_JSON_LENGTH) {
      fail(TOO_LARGE);
      break;
    }
    jsonLength = longer;
    if (day) day.ranges.push(row.range);
    else if (period) period.days.set(key(row.day), { ...row.day, ranges: [row.range] });
    else periods.set(periodKey, { span: row.period, days: new Map([[key(row.day), { ...row.day, ranges: [row.range] }]]) });
  }

  if (errors.length > 0) return { ok: false, errors };
  if (rows === 0) return { ok: false, errors: [{ row: headerAt + 1, message: "failis on ainult päis, aegu pole" }] };

  // File order, by first appearance: the order is the preference (#26; #31 Decisions: "File order
  // (Recommended)"). Rows with the same parent join it wherever they are in the file.
  const timeWindows: TimeWindows = [...periods.values()].map(({ span, days }) => {
    const list = [...days.values()];
    // Without a period in the file, its days form one period from the earliest day to the latest.
    const bounds = span ?? { start: Math.min(...list.map((d) => d.start)), end: Math.max(...list.map((d) => d.end)) };
    return {
      source: "csv" as const,
      ...interval(bounds),
      days: list.map((day) => ({ ...interval(day), ranges: day.ranges.map(interval) })),
    };
  });
  return { ok: true, rows, timeWindows };
}
