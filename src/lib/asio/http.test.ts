// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ASIO_BASE,
  HTTP_DEFAULTS,
  RELAY_ERROR_HEADER,
  RELAY_SECRET_HEADER,
  RELAY_TIMEOUT_HEADER,
  createPageFetcher,
  decodeWindows1252,
  relayFromEnv,
  requestTarget,
  retryAfterMs,
  roomClassUrl,
  roomListUrl,
  weekUrl,
} from "./http";

// Fetchers read the relay from the environment when made; a developer's shell must not change these tests.
beforeEach(() => {
  vi.stubEnv("ASIO_RELAY_URL", "");
  vi.stubEnv("ASIO_RELAY_SECRET", "");
});
afterEach(() => vi.unstubAllEnvs());

const page = (body: Uint8Array | string, init: ResponseInit = {}) =>
  new Response(typeof body === "string" ? body : new Uint8Array(body), init);

function setup(responses: (Response | Error)[]) {
  const fetch = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof Error) throw next;
    return next;
  });
  const sleep = vi.fn(async () => {});
  const fetchPage = createPageFetcher({ fetch, sleep, now: () => Date.parse("2026-11-29T10:00:00Z") });
  return { fetch, sleep, fetchPage };
}

describe("weekUrl", () => {
  it("selects the Tallinn week Monday–Sunday", () => {
    expect(weekUrl({ kind: "room", id: "9001" }, "2026-11-09")).toBe(
      "https://asio.tlu.ee/asio/kalenterit2/index.php?kt=tila&ctila=9001&av=261109261115261109&guest=intranet%2Ftu&lang=est",
    );
  });

  it("crosses the year and escapes the group code", () => {
    expect(weekUrl({ kind: "group", id: "DEMO-1 ok" }, "2026-12-28")).toContain(
      "kt=lk&cluokka=DEMO-1%20ok&av=261228270103261228",
    );
  });

  it("asks for all rooms", () => {
    expect(roomListUrl()).toContain("kt=tila&laji=%25%7C%7C%25");
    expect(roomClassUrl("V%C4LIS")).toBe("https://asio.tlu.ee/asio/kalenterit2/index.php?kt=tila&laji=V%C4LIS%7C%7C%25&guest=intranet%2Ftu&lang=est");
  });
});

describe("retryAfterMs", () => {
  const now = Date.parse("2026-11-29T10:00:00Z");
  it.each([
    [null, null],
    ["", null],
    ["0", 0],
    ["3", 3000],
    ["Sun, 29 Nov 2026 10:00:04 GMT", 4000],
    ["Sun, 29 Nov 2026 09:59:00 GMT", 0], // in the past
    ["soon", null],
  ])("%s → %s", (header, ms) => {
    expect(retryAfterMs(header, now)).toBe(ms);
  });
});

describe("decodeWindows1252", () => {
  it("maps 0x80–0x9F to windows-1252, unlike Node's TextDecoder", () => {
    expect(decodeWindows1252(new Uint8Array([0x80, 0x8a, 0x8e, 0x9a, 0x9e, 0x9f]))).toBe("€ŠŽšžŸ");
  });

  it("keeps the five bytes windows-1252 leaves unused", () => {
    expect(decodeWindows1252(new Uint8Array([0x81, 0x8d, 0x8f, 0x90, 0x9d]))).toBe(
      "\u0081\u008d\u008f\u0090\u009d",
    );
  });

  it("decodes the Estonian letters and ASCII as Latin-1", () => {
    expect(decodeWindows1252(new Uint8Array([0x41, 0xf5, 0xe4, 0xf6, 0xfc, 0xd5]))).toBe("AõäöüÕ");
  });
});

describe("createPageFetcher", () => {
  it("decodes windows-1252, which ASIO sends as ISO-8859-1", async () => {
    // 0x8A is Š and 0x9E is ž in windows-1252; 0xF5 is õ in both.
    const { fetchPage } = setup([page(new Uint8Array([0x8a, 0x9e, 0xf5]))]);
    await expect(fetchPage("u")).resolves.toBe("Šžõ");
  });

  it("sends a User-Agent and a timeout signal", async () => {
    const { fetch, fetchPage } = setup([page("ok")]);
    await fetchPage("u");
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(new Headers(init.headers).get("User-Agent")).toMatch(/Room-finder/);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("retries once after a network error", async () => {
    const { fetch, sleep, fetchPage } = setup([new TypeError("reset"), page("ok")]);
    await expect(fetchPage("u")).resolves.toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("gives up after the second failure", async () => {
    const { fetch, fetchPage } = setup([page("", { status: 503 }), page("", { status: 503 })]);
    await expect(fetchPage("u")).rejects.toMatchObject({ kind: "http" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("waits as long as Retry-After asks, up to the cap", async () => {
    const { sleep, fetchPage } = setup([
      page("", { status: 429, headers: { "Retry-After": "5" } }),
      page("ok"),
    ]);
    await expect(fetchPage("u")).resolves.toBe("ok");
    expect(sleep).toHaveBeenCalledWith(5000);
  });

  it("fails rather than wait longer than the cap", async () => {
    const { fetch, fetchPage } = setup([page("", { status: 429, headers: { "Retry-After": "6" } })]);
    await expect(fetchPage("u")).rejects.toMatchObject({ kind: "http" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry a client error", async () => {
    const { fetch, fetchPage } = setup([page("", { status: 404 })]);
    await expect(fetchPage("u")).rejects.toMatchObject({ kind: "http", message: "ASIO answered 404" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("runs at most two requests at once", async () => {
    let inFlight = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    const fetch = vi.fn(async () => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise<void>((resolve) => releases.push(resolve));
      inFlight--;
      return page("ok");
    });
    const fetchPage = createPageFetcher({ fetch });
    const all = Promise.all([1, 2, 3, 4, 5].map((n) => fetchPage(`u${n}`)));
    while (fetch.mock.calls.length < 5 || releases.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      releases.shift()?.();
    }
    await expect(all).resolves.toHaveLength(5);
    expect(most).toBe(2);
  });
});

describe("retryAfterMs, cases found by the test audit", () => {
  const now = Date.parse("2026-11-29T10:00:00Z");
  it.each([
    ["3.5", null],
    ["-1", null],
    ["1e3", null],
    [" 3 ", 3000],
    ["Sun, 29 Nov 2026 10:00:05 GMT", 5000],
  ])("%j → %s", (header, ms) => {
    expect(retryAfterMs(header, now)).toBe(ms);
  });
});

describe("createPageFetcher, cases found by the test audit", () => {
  it("keeps its chosen constants and User-Agent", async () => {
    expect(HTTP_DEFAULTS).toEqual({ concurrency: 2, timeoutMs: 15_000, maxRetryAfterMs: 5_000, retryDelayMs: 1_000 });
    const { fetch, fetchPage } = setup([page("ok")]);
    await fetchPage("u");
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(new Headers(init.headers).get("User-Agent")).toBe("Room-finder (Tallinn University student project)");
  });

  it("treats a timeout as a network error, retries once after 1 s, then fails", async () => {
    const fetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))),
    );
    const sleep = vi.fn(async () => {});
    const fetchPage = createPageFetcher({ fetch: fetch as unknown as typeof globalThis.fetch, sleep, timeoutMs: 20 });
    await expect(fetchPage("u")).rejects.toMatchObject({ kind: "network" });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("fails as a network error after two network errors", async () => {
    const { fetch, fetchPage } = setup([new TypeError("reset"), new TypeError("reset")]);
    await expect(fetchPage("u")).rejects.toMatchObject({ kind: "network" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("frees its slot after a failed request", async () => {
    const responses = [page("", { status: 404 }), page("ok")];
    const fetchPage = createPageFetcher({ concurrency: 1, fetch: async () => responses.shift()! });
    await expect(fetchPage("a")).rejects.toMatchObject({ kind: "http" });
    await expect(fetchPage("b")).resolves.toBe("ok");
  });

  it.each([
    [428, 1],
    [499, 1],
    [500, 2],
    [503, 2],
  ])("on HTTP %i makes %i request(s)", async (status, calls) => {
    const { fetch, fetchPage } = setup([page("", { status }), page("", { status })]);
    await expect(fetchPage("u")).rejects.toMatchObject({ kind: "http", message: `ASIO answered ${status}` });
    expect(fetch).toHaveBeenCalledTimes(calls);
  });

  it("waits 1 s before the retry when ASIO sends no Retry-After", async () => {
    const { sleep, fetchPage } = setup([page("", { status: 503 }), page("ok")]);
    await fetchPage("u");
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it.each([
    ["2", 2000, true],
    ["Sun, 29 Nov 2026 10:00:05 GMT", 5000, true], // exactly at the cap
    ["Sun, 29 Nov 2026 10:00:06 GMT", null, false], // past it
  ])("Retry-After %j: waits %s ms, retries: %s", async (header, wait, retries) => {
    const { fetch, sleep, fetchPage } = setup([page("", { status: 503, headers: { "Retry-After": header } }), page("ok")]);
    if (retries) await expect(fetchPage("u")).resolves.toBe("ok");
    else await expect(fetchPage("u")).rejects.toMatchObject({ kind: "http" });
    expect(fetch).toHaveBeenCalledTimes(retries ? 2 : 1);
    if (wait !== null) expect(sleep).toHaveBeenCalledWith(wait);
  });
});

describe("relayFromEnv (#107)", () => {
  it.each([
    [{}, null],
    [{ ASIO_RELAY_URL: "" }, null],
    [{ ASIO_RELAY_URL: "   ", ASIO_RELAY_SECRET: "s" }, null],
    [{ ASIO_RELAY_URL: " https://relay.example.ee/asio-relay.php ", ASIO_RELAY_SECRET: " s " }, { url: "https://relay.example.ee/asio-relay.php", secret: "s" }],
    // A URL without a secret is kept, so requests fail loudly instead of going straight to ASIO.
    [{ ASIO_RELAY_URL: "https://relay.example.ee/r.php" }, { url: "https://relay.example.ee/r.php", secret: "" }],
  ])("%j → %j", (env, relay) => {
    expect(relayFromEnv(env)).toEqual(relay);
  });
});

describe("requestTarget (#107)", () => {
  const relay = { url: "https://relay.example.ee/asio-relay.php", secret: "s3cret" };

  it("goes straight to ASIO without a relay", () => {
    const target = requestTarget(roomListUrl(), null);
    expect(target.url).toBe(roomListUrl());
    expect(target.headers).not.toHaveProperty(RELAY_SECRET_HEADER);
  });

  it("sends ASIO's query string to the relay unchanged, percent escapes included", () => {
    const url = `${ASIO_BASE}?kt=co&subhunt=%DClikool&laji=%25%7C%7C%25`;
    const target = requestTarget(url, relay);
    expect(target.url).toBe(`${relay.url}?kt=co&subhunt=%DClikool&laji=%25%7C%7C%25`);
    expect(target.headers[RELAY_SECRET_HEADER]).toBe("s3cret");
    expect(target.headers["User-Agent"]).toContain("Room-finder");
  });

  it.each([ASIO_BASE, `${ASIO_BASE}?`])("sends %s without a query as the bare relay URL", (url) => {
    expect(requestTarget(url, relay).url).toBe(relay.url);
  });

  it.each([
    "https://example.com/?x=1",
    "https://asio.tlu.ee/asio/other.php?kt=tila",
    `${ASIO_BASE}x?kt=tila`,
    `http://asio.tlu.ee/asio/kalenterit2/index.php?kt=tila`,
  ])("refuses to send %s through the relay", (url) => {
    expect(() => requestTarget(url, relay)).toThrow(expect.objectContaining({ kind: "relay" }));
  });

  it.each([
    [8_000, "7500"],
    [500, "0"],
    [100, "0"],
  ])("tells the relay to wait %i ms minus the margin", (timeoutMs, header) => {
    expect(requestTarget(roomListUrl(), relay, timeoutMs).headers[RELAY_TIMEOUT_HEADER]).toBe(header);
  });

  it.each([
    ["http://relay.example.ee/r.php", false],
    ["ftp://relay.example.ee/r.php", false],
    ["not a url", false],
    ["http://127.0.0.1:8080/r.php", true],
    ["http://localhost/r.php", true],
    ["https://relay.example.ee/r.php", true],
  ])("relay URL %s is allowed: %s", (url, allowed) => {
    const run = () => requestTarget(roomListUrl(), { url, secret: "s" });
    if (allowed) expect(run).not.toThrow();
    else expect(run).toThrow(expect.objectContaining({ kind: "relay" }));
  });

  it("refuses a relay without a secret, and never names a secret in the message", () => {
    expect(() => requestTarget(roomListUrl(), { url: relay.url, secret: "" })).toThrow(expect.objectContaining({ kind: "relay" }));
    try {
      requestTarget("https://example.com/", relay);
    } catch (error) {
      expect((error as Error).message).not.toContain("s3cret");
    }
  });
});

describe("createPageFetcher through the relay (#107)", () => {
  const relay = { url: "https://relay.example.ee/asio-relay.php", secret: "s3cret" };
  const refused = (status: number) => new Response("no", { status, headers: { [RELAY_ERROR_HEADER]: "refused" } });

  function viaRelay(responses: Response[]) {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => responses.shift() ?? new Response("", { status: 599 }));
    const sleep = vi.fn(async () => {});
    return { fetch, sleep, fetchPage: createPageFetcher({ fetch, sleep, relay }) };
  }

  it("asks the relay with the secret and decodes ASIO's windows-1252 bytes", async () => {
    const { fetch, fetchPage } = viaRelay([page(new Uint8Array([0x8a, 0x9e]))]);
    expect(await fetchPage(roomListUrl())).toBe("Šž");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${relay.url}?kt=tila&laji=%25%7C%7C%25&guest=intranet%2Ftu&lang=est`);
    expect((init?.headers as Record<string, string>)[RELAY_SECRET_HEADER]).toBe("s3cret");
    expect((init?.headers as Record<string, string>)[RELAY_TIMEOUT_HEADER]).toBe(String(HTTP_DEFAULTS.timeoutMs - 500));
  });

  it("names the relay when it does not answer", async () => {
    const fetchPage = createPageFetcher({ relay, sleep: async () => {}, fetch: vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))) });
    await expect(fetchPage(roomListUrl())).rejects.toMatchObject({ kind: "network", message: expect.stringContaining("relay") });
  });

  it.each([401, 403, 405, 414, 500])("fails at once on the relay's own %i, without a retry", async (status) => {
    const { fetch, fetchPage } = viaRelay([refused(status)]);
    await expect(fetchPage(roomListUrl())).rejects.toMatchObject({ kind: "relay" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([502, 504])("retries the relay's %i once, as ASIO's 5xx", async (status) => {
    const { fetch, fetchPage } = viaRelay([refused(status), page("ok")]);
    expect(await fetchPage(roomListUrl())).toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("treats a 403 passed on from ASIO (no relay header) as ASIO's answer", async () => {
    const { fetchPage } = viaRelay([new Response("geoblocked", { status: 403 })]);
    await expect(fetchPage(roomListUrl())).rejects.toMatchObject({ kind: "http", message: "ASIO answered 403" });
  });

  it("passes ASIO's Retry-After on 503 through the relay", async () => {
    const { sleep, fetchPage } = viaRelay([new Response("", { status: 503, headers: { "Retry-After": "2" } }), page("ok")]);
    expect(await fetchPage(roomListUrl())).toBe("ok");
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it("does not ask anything when the relay has no secret", async () => {
    const fetch = vi.fn();
    const fetchPage = createPageFetcher({ fetch, relay: { url: relay.url, secret: "" } });
    await expect(fetchPage(roomListUrl())).rejects.toMatchObject({ kind: "relay" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
