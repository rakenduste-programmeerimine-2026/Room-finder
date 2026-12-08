// @vitest-environment node
/**
 * Contract tests for the ASIO relay (relay/asio-relay.php, #107), run with `npm run test:relay`.
 *
 * - Local (default): starts the PHP file with PHP's built-in server in front of a
 *   stand-in ASIO on 127.0.0.1. Needs PHP 7.4+ with cURL (`php`, or the path in
 *   RELAY_PHP), or Docker with RELAY_PHP_DOCKER set to a PHP image such as
 *   `php:8.3-cli`; fails, never skips, without them.
 * - Deployed: with ASIO_RELAY_TEST_URL and ASIO_RELAY_TEST_SECRET set, checks that
 *   relay instead, and reads one real ASIO page (the room list) through it. Run it
 *   from outside Estonia to prove the relay gets past the geoblock.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RELAY_ERROR_HEADER, RELAY_SECRET_HEADER, RELAY_TIMEOUT_HEADER, decodeWindows1252 } from "../../src/lib/asio/http";

const RELAY_DIR = fileURLToPath(new URL("../../relay", import.meta.url));
const deployedUrl = process.env.ASIO_RELAY_TEST_URL?.trim();
const deployedSecret = process.env.ASIO_RELAY_TEST_SECRET?.trim() ?? "";
const SECRET = "test-secret-0123456789abcdef-0123456789";

const listen = (server: Server) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitUntilUp(url: string, php: ChildProcess) {
  for (let i = 0; i < 100; i++) {
    if (php.exitCode !== null) throw new Error(`PHP stopped (exit ${php.exitCode}). Is PHP 7.4+ with cURL installed? Set RELAY_PHP to its path.`);
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("PHP's built-in server did not start");
}

const dockerImage = process.env.RELAY_PHP_DOCKER?.trim();
let containers = 0;

/** PHP's built-in server for the relay folder: local PHP, or the same in a Docker container. */
function spawnPhp(port: number, env: Record<string, string>): { php: ChildProcess; stop: () => void } {
  const settings = { ASIO_RELAY_CONFIG: "/no-such-config.php", ...env };
  if (!dockerImage) {
    const php = spawn(process.env.RELAY_PHP ?? "php", ["-S", `127.0.0.1:${port}`, "-t", RELAY_DIR], {
      env: { ...process.env, ...settings },
      stdio: "ignore",
    });
    return { php, stop: () => php.kill() };
  }
  // In the container the host's 127.0.0.1 is host.docker.internal.
  const name = `room-finder-relay-test-${process.pid}-${++containers}`;
  const flags = Object.entries(settings).flatMap(([key, value]) => ["-e", `${key}=${value.replace("127.0.0.1", "host.docker.internal")}`]);
  const php = spawn(
    "docker",
    ["run", "--rm", "--name", name, "--add-host=host.docker.internal:host-gateway", "-p", `127.0.0.1:${port}:${port}`,
      "--mount", `type=bind,src=${RELAY_DIR},dst=/relay,readonly`, ...flags, dockerImage, "php", "-S", `0.0.0.0:${port}`, "-t", "/relay"],
    { stdio: "ignore" },
  );
  // Synchronous, so the container is gone before the test process exits.
  return { php, stop: () => execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" }) };
}

/** A relay started locally with its own PHP server and settings. */
async function startRelay(env: Record<string, string>) {
  const port = await freePort();
  const { php, stop } = spawnPhp(port, env);
  php.on("error", () => {}); // a missing binary shows up as exitCode in waitUntilUp
  const url = `http://127.0.0.1:${port}/asio-relay.php`;
  await waitUntilUp(url, php);
  return { url, stop };
}

describe.skipIf(deployedUrl)("ASIO relay, local (stand-in ASIO)", () => {
  const seen: { url: string; headers: IncomingMessage["headers"] }[] = [];
  let asio: Server;
  let relay: { url: string; stop: () => void };
  let unconfigured: { url: string; stop: () => void };

  beforeAll(async () => {
    // The stand-in ASIO answers by the query: ?status=…, ?retry=…, ?slow=ms; otherwise windows-1252 bytes.
    asio = createServer((request, response) => {
      seen.push({ url: request.url ?? "", headers: request.headers });
      const query = new URL(request.url ?? "/", "http://x").searchParams;
      const slow = Number(query.get("slow") ?? 0);
      setTimeout(() => {
        const headers: Record<string, string> = { "Content-Type": query.get("type") ?? "text/html; charset=ISO-8859-1" };
        if (query.get("retry")) headers["Retry-After"] = query.get("retry")!;
        if (query.get("status") === "302") headers.Location = "https://example.com/";
        response.writeHead(Number(query.get("status") ?? 200), headers);
        response.end(Buffer.from([0x3c, 0x70, 0x3e, 0x8a, 0x9e, 0xdc]));
      }, slow);
    });
    const asioPort = await listen(asio);
    const upstream = `http://127.0.0.1:${asioPort}/asio/kalenterit2/index.php`;
    [relay, unconfigured] = await Promise.all([
      startRelay({ ASIO_RELAY_SECRET: SECRET, ASIO_RELAY_UPSTREAM: upstream }),
      startRelay({ ASIO_RELAY_SECRET: "too-short", ASIO_RELAY_UPSTREAM: upstream }),
    ]);
  }, 30_000);

  afterAll(() => {
    relay?.stop();
    unconfigured?.stop();
    asio?.close();
  });

  const ask = (query: string, headers: Record<string, string> = { [RELAY_SECRET_HEADER]: SECRET }, init: RequestInit = {}) =>
    fetch(`${relay.url}${query}`, { ...init, headers: { "User-Agent": "Room-finder test", ...headers } });

  it("forwards the query string unchanged and returns ASIO's bytes and Content-Type", async () => {
    seen.length = 0;
    const response = await ask("?kt=co&subhunt=%DClikool&laji=%25%7C%7C%25");
    expect(response.status).toBe(200);
    expect(response.headers.get(RELAY_ERROR_HEADER)).toBeNull();
    expect(response.headers.get("content-type")).toBe("text/html; charset=ISO-8859-1");
    expect(decodeWindows1252(await response.arrayBuffer())).toBe("<p>ŠžÜ");
    expect(seen[0].url).toBe("/asio/kalenterit2/index.php?kt=co&subhunt=%DClikool&laji=%25%7C%7C%25");
    expect(seen[0].headers["user-agent"]).toContain("Room-finder");
    expect(seen[0].headers).not.toHaveProperty(RELAY_SECRET_HEADER.toLowerCase());
  });

  it("passes a Content-Type without a charset on as it is, not as UTF-8", async () => {
    expect((await ask("?type=text/html")).headers.get("content-type")).toBe("text/html");
  });

  it("forwards a request without a query to the bare ASIO address", async () => {
    seen.length = 0;
    expect((await ask("")).status).toBe(200);
    expect(seen[0].url).toBe("/asio/kalenterit2/index.php");
  });

  it.each([
    ["no secret", {}],
    ["a wrong secret", { [RELAY_SECRET_HEADER]: `${SECRET}x` }],
    ["the secret's prefix", { [RELAY_SECRET_HEADER]: SECRET.slice(0, -1) }],
  ])("refuses %s with 401 and never calls ASIO", async (_name, headers) => {
    seen.length = 0;
    const response = await ask("?kt=tila", headers);
    expect(response.status).toBe(401);
    expect(response.headers.get(RELAY_ERROR_HEADER)).toBe("wrong-secret");
    expect(seen).toHaveLength(0);
  });

  it.each(["POST", "PUT", "DELETE"])("refuses %s with 405", async (method) => {
    const response = await ask("?kt=tila", undefined, { method });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });

  it.each([
    [2048, 200],
    [2049, 414],
  ])("a query of %i bytes answers %i", async (bytes, status) => {
    const response = await ask(`?${"a".repeat(bytes)}`);
    expect(response.status).toBe(status);
  });

  it("refuses everything while its secret is missing or shorter than 32 bytes", async () => {
    const response = await fetch(`${unconfigured.url}?kt=tila`, { headers: { [RELAY_SECRET_HEADER]: "too-short" } });
    expect(response.status).toBe(500);
    expect(response.headers.get(RELAY_ERROR_HEADER)).toBe("not-configured");
  });

  it.each([403, 404, 429, 503])("passes ASIO's %i on without its own error header", async (status) => {
    const response = await ask(`?status=${status}`);
    expect(response.status).toBe(status);
    expect(response.headers.get(RELAY_ERROR_HEADER)).toBeNull();
  });

  it("passes Retry-After on", async () => {
    expect((await ask("?status=503&retry=7")).headers.get("retry-after")).toBe("7");
  });

  it("does not follow or pass on ASIO's redirects", async () => {
    const response = await ask("?status=302", undefined, { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBeNull();
  });

  it("answers 504 when ASIO is slower than the caller's wait (clamped to at least 1 s)", async () => {
    const started = Date.now();
    const response = await ask("?slow=2500", { [RELAY_SECRET_HEADER]: SECRET, [RELAY_TIMEOUT_HEADER]: "0" });
    expect(response.status).toBe(504);
    expect(response.headers.get(RELAY_ERROR_HEADER)).toBe("upstream-timeout");
    expect(Date.now() - started).toBeLessThan(2400);
  });

  it("waits longer when the caller allows it", async () => {
    expect((await ask("?slow=1500", { [RELAY_SECRET_HEADER]: SECRET, [RELAY_TIMEOUT_HEADER]: "5000" })).status).toBe(200);
  });

  it("answers 502 when ASIO cannot be reached", async () => {
    const closed = await freePort();
    const dead = await startRelay({ ASIO_RELAY_SECRET: SECRET, ASIO_RELAY_UPSTREAM: `http://127.0.0.1:${closed}/index.php` });
    try {
      const response = await fetch(`${dead.url}?kt=tila`, { headers: { [RELAY_SECRET_HEADER]: SECRET } });
      expect(response.status).toBe(502);
      expect(response.headers.get(RELAY_ERROR_HEADER)).toBe("upstream-unreachable");
    } finally {
      dead.stop();
    }
  });
});

describe.runIf(deployedUrl)("ASIO relay, deployed", () => {
  const ask = (query: string, secret: string, init: RequestInit = {}) =>
    fetch(`${deployedUrl}${query}`, { ...init, headers: { [RELAY_SECRET_HEADER]: secret } });

  it("refuses a wrong secret", async () => {
    expect((await ask("?kt=tila", "wrong")).status).toBe(401);
  });

  it("refuses POST", async () => {
    expect((await ask("?kt=tila", deployedSecret, { method: "POST" })).status).toBe(405);
  });

  // One real ASIO request (politeness, #21): the room list.
  it("reads ASIO's room list through the relay", async () => {
    const response = await ask("?kt=tila&laji=%25%7C%7C%25&guest=intranet%2Ftu&lang=est", deployedSecret);
    expect(response.headers.get(RELAY_ERROR_HEADER)).toBeNull();
    expect(response.status).toBe(200);
    expect(decodeWindows1252(await response.arrayBuffer())).toMatch(/ctila=/);
  }, 20_000);
});
