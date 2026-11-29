// @vitest-environment node
/**
 * The cached entry point. Vitest does not run "use cache", so the cache
 * itself is checked by `npm run build` and on Vercel; this pins what the
 * wrapper chooses: the 2-hour lifetime, that `fresh` skips the cache, the
 * room list's lifetime, and one 2-request limit shared by every search.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cacheLife = vi.fn();
vi.mock("next/cache", () => ({ cacheLife }));

const MONDAY = "2026-11-09";
const weekPage = `<html>ASIO EduERP <a href="?av=261109261115261109">x</a>
<a onclick="window.open('../kokvar/kal_selaus.php?func=kv_uusi&pvm=261109&tila=9001&varaus=1&rz=1')"><b>10:15 - 11:45<br/>DEM6001.DT Demo</b><br/>DEMO-101 <br/></a></html>`;
const roomPage = `<a href="?kt=tila&ctila=9001" title="Seminariruum* (20)" class="l_browsing" >DEMO-101</a>`;

let fetch: ReturnType<typeof vi.fn>;
beforeEach(() => {
  cacheLife.mockClear();
  fetch = vi.fn(async (url: string) => new Response(url.includes("laji=") ? roomPage : weekPage));
  vi.stubGlobal("fetch", fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe("createAsioSearch", () => {
  it("loads a week through the cache with a 2-hour lifetime", async () => {
    const { createAsioSearch } = await import("./index");
    const bookings = await createAsioSearch().week({ kind: "room", id: "9001" }, MONDAY);
    expect(bookings).toEqual([{ id: "1", start: "2026-11-09T08:15:00Z", end: "2026-11-09T09:45:00Z", courses: ["DEM6001.DT"] }]);
    expect(fetch.mock.calls[0][0]).toContain("kt=tila&ctila=9001&av=261109261115261109");
    expect(cacheLife).toHaveBeenCalledWith({ stale: 7200, revalidate: 7200, expire: 7200 });
  });

  it("skips the cache for a fresh load", async () => {
    const { createAsioSearch } = await import("./index");
    await createAsioSearch().week({ kind: "group", id: "DEMO-1" }, MONDAY, { fresh: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it("caches the room list for hours", async () => {
    const { createAsioSearch } = await import("./index");
    await expect(createAsioSearch().rooms()).resolves.toEqual([
      { id: "9001", code: "DEMO-101", capacity: 20, restricted: true },
    ]);
    expect(cacheLife).toHaveBeenCalledWith("hours");
  });

  it("shares one limit of 2 requests between searches", async () => {
    const { createAsioSearch } = await import("./index");
    let inFlight = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    fetch.mockImplementation(async () => {
      most = Math.max(most, ++inFlight);
      await new Promise<void>((resolve) => releases.push(resolve));
      inFlight--;
      return new Response(weekPage);
    });
    const [a, b] = [createAsioSearch(), createAsioSearch()];
    const all = Promise.all([
      a.week({ kind: "room", id: "1" }, MONDAY),
      a.week({ kind: "room", id: "2" }, MONDAY),
      b.week({ kind: "room", id: "3" }, MONDAY),
      b.week({ kind: "room", id: "4" }, MONDAY),
    ]);
    while (fetch.mock.calls.length < 4 || releases.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      releases.shift()?.();
    }
    await all;
    expect(most).toBe(2);
  });
});
