/**
 * Polite HTTP access to ASIO's guest calendar (#21): a few requests at a time,
 * a timeout, one retry that honours Retry-After, and windows-1252 decoding.
 */
import { addDays, type LocalDate } from "./tallinn";
import { AsioError, type AsioResource } from "./types";

export const ASIO_BASE = "https://asio.tlu.ee/asio/kalenterit2/index.php";
const USER_AGENT = "Room-finder (Tallinn University student project)";

/** Constants are Claude's choices, open to change (#21 Unconfirmed decisions). */
export const HTTP_DEFAULTS = {
  concurrency: 2,
  timeoutMs: 15_000,
  /** A longer Retry-After fails the request instead of waiting. */
  maxRetryAfterMs: 5_000,
  /** The wait before the retry when ASIO sends no Retry-After. */
  retryDelayMs: 1_000,
};

/** "2026-11-09" → "261109", the date format in ASIO's `av` parameter. */
const asioDate = (date: LocalDate) => date.slice(2).replaceAll("-", "");

/** The guest-calendar URL of one resource's week. */
export function weekUrl(resource: AsioResource, monday: LocalDate): string {
  const first = asioDate(monday);
  const av = first + asioDate(addDays(monday, 6)) + first;
  const which =
    resource.kind === "room"
      ? `kt=tila&ctila=${encodeURIComponent(resource.id)}`
      : `kt=lk&cluokka=${encodeURIComponent(resource.id)}`;
  return `${ASIO_BASE}?${which}&av=${av}&guest=intranet%2Ftu&lang=est`;
}

/** The table of all rooms. */
export const roomListUrl = () =>
  `${ASIO_BASE}?kt=tila&laji=%25%7C%7C%25&guest=intranet%2Ftu&lang=est`;

/** The rooms of one room class (#68); `param` is the class's `laji` value as the page links it. */
export const roomClassUrl = (param: string) =>
  `${ASIO_BASE}?kt=tila&laji=${param}%7C%7C%25&guest=intranet%2Ftu&lang=est`;

/** Milliseconds to wait from a Retry-After header (seconds or an HTTP date), or null. */
export function retryAfterMs(header: string | null, now: number): number | null {
  if (header === null || header.trim() === "") return null;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  // Only an HTTP date ("Sun, 29 Nov 2026 10:00:05 GMT"); Date.parse would also
  // read "3.5" or "-1" as dates in 2001.
  if (!/^[A-Za-z]{3}, /.test(value)) return null;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

// windows-1252's characters for the bytes 0x80–0x9F; the five unused bytes keep their code.
const CP1252 =
  "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
const latin1 = new TextDecoder("latin1");

/**
 * ASIO declares ISO-8859-1 but sends windows-1252 bytes (Š is 0x8A, ž 0x9E).
 * Node 24's TextDecoder("windows-1252") decodes those bytes as ISO-8859-1
 * control characters, so they are mapped here.
 */
export function decodeWindows1252(bytes: Uint8Array | ArrayBuffer): string {
  return latin1
    .decode(bytes)
    .replace(/[\u0080-\u009f]/g, (c) => CP1252[c.charCodeAt(0) - 0x80]);
}

type Options = typeof HTTP_DEFAULTS & {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
};

/**
 * A page fetcher that runs at most `concurrency` requests at once. The body is
 * decoded with decodeWindows1252, never with `response.text()`.
 */
export function createPageFetcher(options: Partial<Options> = {}) {
  const o: Options = {
    ...HTTP_DEFAULTS,
    fetch: (...args) => fetch(...args),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
    ...options,
  };
  let running = 0;
  const waiting: (() => void)[] = [];

  async function slot<T>(work: () => Promise<T>): Promise<T> {
    if (running >= o.concurrency) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  }

  /** One attempt: the page, or how long to wait before the retry (null: don't retry). */
  async function attempt(url: string): Promise<{ page: string } | { error: AsioError; wait: number | null }> {
    let response: Response;
    try {
      response = await o.fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(o.timeoutMs),
      });
    } catch (cause) {
      const error = new AsioError("network", `ASIO did not answer: ${(cause as Error).message}`);
      return { error, wait: o.retryDelayMs };
    }
    if (response.ok) return { page: decodeWindows1252(await response.arrayBuffer()) };

    const error = new AsioError("http", `ASIO answered ${response.status}`);
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable) return { error, wait: null };
    const asked = retryAfterMs(response.headers.get("Retry-After"), o.now());
    if (asked === null) return { error, wait: o.retryDelayMs };
    return { error, wait: asked <= o.maxRetryAfterMs ? asked : null };
  }

  return function fetchPage(url: string): Promise<string> {
    return slot(async () => {
      const first = await attempt(url);
      if ("page" in first) return first.page;
      if (first.wait === null) throw first.error;
      await o.sleep(first.wait);
      const second = await attempt(url);
      if ("page" in second) return second.page;
      throw second.error;
    });
  };
}
