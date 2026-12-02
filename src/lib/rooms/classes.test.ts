// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { CLASS_FETCH, DEFAULT_CLASS_RULES, RoomClassError, readRoomClasses, ruleFor } from "./classes";

const classLink = (param: string, text: string) =>
  `<a href="/asio/kalenterit2/index.php?kt=tila&laji=${param}%7C%7C%25&guest=intranet%2Ftu&lang=est&ss_ttkal=" >${text}</a>`;
const MENU = [classLink("ARV", "ARV"), classLink("AUD10-20", "AUD10-20"), classLink("V%C4LIS", "VÄLIS"), classLink("RAK", "RAK")].join("\n");
const roomLink = (id: string) => `<a href="/asio/kalenterit2/index.php?kt=tila&amp;guest=intranet%2Ftu&ctila=${id}" title="Ruum (20)"  class="l_browsing" >R-${id}</a>`;
const page = (...ids: string[]) => [MENU, ...ids.map(roomLink)].join("\n");

/** ASIO's class pages by `laji` value; a function answer can fail. */
function asio(pages: Record<string, string | (() => string)>) {
  const asked: string[] = [];
  const fetchPage = vi.fn(async (url: string) => {
    const param = /laji=([^&]*)%7C%7C%25/.exec(url)![1];
    asked.push(param);
    const answer = pages[param];
    if (answer === undefined) throw new Error(`no page for ${param}`);
    return typeof answer === "function" ? answer() : answer;
  });
  return { fetchPage, asked };
}

const quiet = { sleep: async () => {}, log: () => {} };

describe("readRoomClasses", () => {
  it("gives every listed room its class, reading the required VÄLIS page first, one page at a time", async () => {
    const { fetchPage, asked } = asio({ ARV: page("1", "2"), "AUD10-20": page("3"), "V%C4LIS": page("9"), RAK: page() });
    const sleep = vi.fn(async () => {});
    const { classOf, complete } = await readRoomClasses(fetchPage, MENU, { ...quiet, sleep });
    expect(asked).toEqual(["V%C4LIS", "ARV", "AUD10-20", "RAK"]);
    expect(Object.fromEntries(classOf)).toEqual({ "1": "ARV", "2": "ARV", "3": "AUD10-20", "9": "VÄLIS" });
    expect(complete).toBe(true);
    expect(sleep).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledWith(CLASS_FETCH.gapMs);
  });

  it("marks the result incomplete when an optional page fails, and keeps the other classes", async () => {
    const log = vi.fn();
    const { fetchPage } = asio({ ARV: () => { throw new Error("ASIO answered 503"); }, "AUD10-20": page("3"), "V%C4LIS": page("9"), RAK: page() });
    const { classOf, complete } = await readRoomClasses(fetchPage, MENU, { ...quiet, log });
    expect(Object.fromEntries(classOf)).toEqual({ "3": "AUD10-20", "9": "VÄLIS" });
    expect(complete).toBe(false);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("ARV could not be read"));
  });

  it("fails when the required VÄLIS page cannot be read", async () => {
    const { fetchPage } = asio({ ARV: page("1"), "AUD10-20": page(), RAK: page() });
    await expect(readRoomClasses(fetchPage, MENU, quiet)).rejects.toThrow(RoomClassError);
  });

  it("treats the classes it is given as required instead of VÄLIS (#74 \"Editable for all\")", async () => {
    // An admin stopped syncing ARV and started syncing VÄLIS: the ARV page is now the one it cannot do without.
    const { fetchPage, asked } = asio({ ARV: page("1"), "AUD10-20": page("3"), RAK: page() });
    const { classOf, complete } = await readRoomClasses(fetchPage, MENU, { ...quiet, required: ["ARV"] });
    expect(asked[0]).toBe("ARV");
    expect(Object.fromEntries(classOf)).toEqual({ "1": "ARV", "3": "AUD10-20" });
    expect(complete).toBe(false);
  });

  it("fails when a page it is told is required cannot be read", async () => {
    const { fetchPage } = asio({ "AUD10-20": page(), "V%C4LIS": page("9"), RAK: page() });
    await expect(readRoomClasses(fetchPage, MENU, { ...quiet, required: ["ARV"] })).rejects.toThrow(RoomClassError);
  });

  it("requires no page when every class is synced", async () => {
    const { fetchPage } = asio({ ARV: page("1") });
    const { classOf, complete } = await readRoomClasses(fetchPage, MENU, { ...quiet, required: [] });
    expect(Object.fromEntries(classOf)).toEqual({ "1": "ARV" });
    expect(complete).toBe(false);
  });

  it("fails when the room list links to no classes (a changed layout)", async () => {
    await expect(readRoomClasses(asio({}).fetchPage, "<html>ASIO</html>", quiet)).rejects.toThrow("no room classes");
  });

  it("stops reading optional pages at the time limit, but never skips the required one", async () => {
    let t = 0;
    const { fetchPage, asked } = asio({ ARV: page("1"), "AUD10-20": page("3"), "V%C4LIS": page("9"), RAK: page() });
    const now = () => t;
    const sleep = async () => { t += CLASS_FETCH.limitMs; }; // every gap uses up the whole limit
    const { classOf, complete } = await readRoomClasses(fetchPage, MENU, { ...quiet, now, sleep });
    expect(asked).toEqual(["V%C4LIS"]);
    expect(Object.fromEntries(classOf)).toEqual({ "9": "VÄLIS" });
    expect(complete).toBe(false);
  });

  it("still reads a page that starts just before the limit", async () => {
    let t = 0;
    const { fetchPage, asked } = asio({ ARV: page("1"), "AUD10-20": page("3"), "V%C4LIS": page("9"), RAK: page() });
    const sleep = async () => { t += CLASS_FETCH.limitMs / 2 - 1; }; // the 2nd gap ends 2 ms before the limit
    const { complete } = await readRoomClasses(fetchPage, MENU, { ...quiet, now: () => t, sleep });
    expect(asked).toEqual(["V%C4LIS", "ARV", "AUD10-20"]);
    expect(complete).toBe(false);
  });

  it("leaves a room listed under two classes unclassified, so it keeps its class", async () => {
    const { fetchPage } = asio({ ARV: page("1", "5"), "AUD10-20": page("5"), "V%C4LIS": page(), RAK: page() });
    const { classOf, complete } = await readRoomClasses(fetchPage, MENU, quiet);
    expect(classOf.has("5")).toBe(false);
    expect(classOf.get("1")).toBe("ARV");
    expect(complete).toBe(false);
  });
});

describe("class rules (#68 Decisions)", () => {
  it.each([
    ["ARV", { complexity: "institute_permission", restricted: true, synced: true }],
    ["NOU", { complexity: "contact_owner", restricted: true, synced: true }],
    ["SPE", { complexity: "contact_owner", restricted: true, synced: true }],
    ["ÜLD", { complexity: "contact_owner", restricted: true, synced: true }],
    ["RAK", { complexity: "contact_owner", restricted: true, synced: true }],
    ["VÄLIS", { complexity: null, restricted: true, synced: false }],
    ["AUD31-40", { complexity: null, restricted: false, synced: true }],
    [null, { complexity: null, restricted: false, synced: true }],
    ["ZZ_nonstrukt", { complexity: null, restricted: false, synced: true }], // a class without a rule sets nothing
  ])("%s → %o", (asioClass, rule) => {
    expect(ruleFor(DEFAULT_CLASS_RULES, asioClass)).toEqual(rule);
  });
});
