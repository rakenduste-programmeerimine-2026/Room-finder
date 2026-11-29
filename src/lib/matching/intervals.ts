import type { UtcInstant } from "./types";

/** A half-open interval [start, end) in epoch milliseconds, UTC. */
export type Span = { start: number; end: number };

export const MINUTE = 60_000;

export const toMs = (instant: UtcInstant): number => Date.parse(instant);

/** Formats as data model 4.5 requires: whole seconds, "Z", no milliseconds. */
export const toInstant = (ms: number): UtcInstant => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Sorts and merges overlapping or touching spans, so that starts and ends are both ascending. */
export function mergeSpans(spans: Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  return merged;
}

/** Whether [start, end) overlaps any of the merged spans; binary search for the first span ending after start. */
export function overlapsAny(merged: Span[], start: number, end: number): boolean {
  let low = 0;
  let high = merged.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (merged[middle].end > start) high = middle;
    else low = middle + 1;
  }
  return low < merged.length && merged[low].start < end;
}
