// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { DEGREE_TABS, catalogueTabUrl, courseSearchUrl, catalogueEdition, decodeEntities, encodeCp1252, loadCatalogue, prepareCourseQuery, parseCatalogueTab, parseCourseSearch, type DegreeTab } from "./catalogue";

/** A catalogue row as ASIO writes it (synthetic codes and names). */
const row = (code: string, name: string) =>
  `<tr><td width=684><small><input type="checkbox" name="clk[]" value="${code}" > <a href="/asio/kalenterit2/index.php?kt=lk&yks=&cluokka=${code}&av=261130261206261130&guest=intranet%2Ftu&lang=est&amp;jagu=4" title="${name ? `${code} ${name}` : code}" onmouseover="return overlib('&lt;b&gt;${code}&lt;/b&gt;', WIDTH, 250, ABOVE, CENTER);" onmouseout="return nd();">${name || code}</a></small></td></tr>`;
const tab = (...rows: string[]) => `<form action="index.php?kt=lk">${rows.join("\n")}</form>`;

describe("parseCatalogueTab", () => {
  it("reads code, name, curriculum code, programme, specialisation and the tab's degree level", () => {
    const html = tab(
      row("DEMOB", "Demo uuringud"),
      row("DEMOB_alpha-1", "Demo uuringud (Alfa suund) 1. õ.-a."),
      row("DEMOB-2", "Demo uuringud 2.õ.-a."),
      row("A-DEMO_vahetus", ""),
    );
    expect(parseCatalogueTab(html, "Magistriõpe")).toEqual([
      { code: "DEMOB", name: "Demo uuringud", programmeCode: "DEMOB", programme: "Demo uuringud", degreeLevel: "Magistriõpe" },
      {
        code: "DEMOB_alpha-1",
        name: "Demo uuringud (Alfa suund) 1. õ.-a.",
        programmeCode: "DEMOB",
        programme: "Demo uuringud",
        specialisation: "Alfa suund",
        degreeLevel: "Magistriõpe",
      },
      { code: "DEMOB-2", name: "Demo uuringud 2.õ.-a.", programmeCode: "DEMOB", programme: "Demo uuringud", degreeLevel: "Magistriõpe" },
      // a cross-programme group with no name of its own (#48 Decisions: "Everything ASIO lists")
      { code: "A-DEMO_vahetus", name: "A-DEMO_vahetus", programmeCode: "A-DEMO", programme: "A-DEMO_vahetus", degreeLevel: "Magistriõpe" },
    ]);
  });

  it("lists a code once, and accepts a tab without groups", () => {
    expect(parseCatalogueTab(tab(row("DEMOB", "Demo"), row("DEMOB", "Demo")), "x")).toHaveLength(1);
    expect(parseCatalogueTab(tab(), "x")).toEqual([]);
  });

  it("keeps brackets inside a name that has no specialisation at the end", () => {
    expect(parseCatalogueTab(tab(row("DEMOD", "Demo (DT) uuringud")), "x")[0]).toMatchObject({ programme: "Demo (DT) uuringud" });
  });

  it("rejects a page that is not a catalogue tab", () => {
    expect(() => parseCatalogueTab("<html>ASIO EduERP</html>", "x")).toThrow("not a catalogue tab");
  });
});

/** A course search result as ASIO writes it. */
const course = (code: string, name: string) =>
  `<div style="padding:3px;"><a href="?kt=co&amp;av=261130261206261130&amp;ckurssi=${code}&amp;subhunt=demo&amp;guest=intranet/tu&amp;lang=est">
     <strong style="margin-right:15px;">${code}</strong> ${name}
   </a></div>`;
const search = (...results: string[]) => `<input name="subhunt" type="text" value="demo" />${results.join("\n")}`;

describe("parseCourseSearch", () => {
  it("reads each course's code in ASIO's form and its name, once, in ASIO's order", () => {
    const html = search(course("DEM6001.DT", "Demo  programmeerimine"), course("DEM5002.HK", "Demo II"), course("DEM6001.DT", "Demo programmeerimine"));
    expect(parseCourseSearch(html)).toEqual([
      { code: "DEM6001.DT", name: "Demo programmeerimine" },
      { code: "DEM5002.HK", name: "Demo II" },
    ]);
  });

  it("finds nothing on a search without results, and rejects another page", () => {
    expect(parseCourseSearch(search())).toEqual([]);
    expect(() => parseCourseSearch("<html>ASIO</html>")).toThrow("not the course search");
  });
});

describe("URLs", () => {
  it("asks for a tab in the given week and searches by code and name", () => {
    expect(catalogueTabUrl(5, "261130", "261206")).toBe(
      "https://asio.tlu.ee/asio/kalenterit2/index.php?kt=lk&av=261130261206261130&guest=intranet%2Ftu&lang=est&jagu=5",
    );
    expect(courseSearchUrl("DEMO%20%F5pe")).toContain("subpick=mix&subhunt=DEMO%20%F5pe&subsearch=Otsi");
  });
});

describe("encodeCp1252", () => {
  it.each([
    ["õpetaja", "%F5petaja"],
    ["ÕÄÖÜ äöü", "%D5%C4%D6%DC%20%E4%F6%FC"],
    ["Šveits žanr", "%8Aveits%20%9Eanr"],
    ["IFI6227.DT & co/1", "IFI6227.DT%20%26%20co%2F1"],
  ])("%s → %s", (text, encoded) => {
    expect(encodeCp1252(text)).toBe(encoded);
  });

  it.each(["Łódź", "日本", "emoji 🙂"])("has no Windows-1252 bytes for %s", (text) => {
    expect(encodeCp1252(text)).toBeNull();
  });
});

describe("loadCatalogue", () => {
  it("reads the four degree-level tabs in order and keeps a code from its first tab", async () => {
    const pages = new Map<number, string>([
      [4, tab(row("DEMOB-1", "Demo 1. õ.-a."), row("A-DEMO", ""))],
      [5, tab(row("DEMOM-1", "Demo 1. õ.-a."), row("A-DEMO", ""))],
      [6, tab(row("DEMOD", "Demo"))],
      [7, tab()],
    ]);
    const readTab = vi.fn(async (t: DegreeTab) => parseCatalogueTab(pages.get(t.jagu)!, t.degreeLevel));
    const groups = await loadCatalogue(readTab);
    expect(readTab.mock.calls.map(([t]) => t.jagu)).toEqual([4, 5, 6, 7]);
    expect(groups.map((g) => [g.code, g.degreeLevel])).toEqual([
      ["DEMOB-1", DEGREE_TABS[0].degreeLevel],
      ["A-DEMO", DEGREE_TABS[0].degreeLevel],
      ["DEMOM-1", "Magistriõpe"],
      ["DEMOD", "Doktoriõpe"],
    ]);
  });

  it("fails when no tab lists any group (a changed layout)", async () => {
    await expect(loadCatalogue(async () => [])).rejects.toThrow("no groups");
  });
});

describe("decodeEntities", () => {
  it.each([
    ["k&auml;sit&ouml;&ouml;", "käsitöö"],
    ["&Otilde;pe &amp; &quot;teadus&quot;", 'Õpe & "teadus"'],
    ["&#245;&#xE4;", "õä"],
    ["Ilma", "Ilma"],
  ])("%s → %s", (text, decoded) => {
    expect(decodeEntities(text)).toBe(decoded);
  });

  it("fails on an entity ASIO is not known to use", () => {
    expect(() => decodeEntities("&eacute;")).toThrow("unknown entity");
  });
});

describe("cross-checks", () => {
  it("fails a tab whose row could not be read, instead of losing it", () => {
    expect(() => parseCatalogueTab(tab(row("DEMOB", "Demo"), `<input type="checkbox" name="clk[]" value="DEMOX">`), "x")).toThrow("could not be read");
  });

  it("decodes entities in course names, and fails a result it could not read", () => {
    expect(parseCourseSearch(search(course("DEM5001.HK", "Demo k&auml;sit&ouml;&ouml;")))).toEqual([{ code: "DEM5001.HK", name: "Demo käsitöö" }]);
    expect(() => parseCourseSearch(search(`<a href="?kt=co&amp;ckurssi=DEM1">broken</a>`))).toThrow("could not be read");
  });
});

describe("prepareCourseQuery", () => {
  it.each([
    ["  Veebi   programmeerimine ", { ok: true, key: "veebi programmeerimine", encoded: "veebi%20programmeerimine" }],
    ["IFI", { ok: true, key: "ifi", encoded: "ifi" }],
    ["ÕPE", { ok: true, key: "õpe", encoded: "%F5pe" }],
    ["õpe", { ok: true, key: "õpe", encoded: "%F5pe" }], // NFC: o + combining tilde is õ
    ["ab", { ok: false, reason: "too_short" }],
    ["  a b ", { ok: true, key: "a b", encoded: "a%20b" }],
    ["x".repeat(64), { ok: true, key: "x".repeat(64), encoded: "x".repeat(64) }],
    ["x".repeat(65), { ok: false, reason: "too_long" }],
    ["Łódź", { ok: false, reason: "unsupported" }],
  ])("%j → %o", (raw, query) => {
    expect(prepareCourseQuery(raw)).toEqual(query);
  });
});

describe("database limits (data model 5.2)", () => {
  const code = (n: number) => `D${"X".repeat(n - 1)}`;
  const text = (n: number) => "a".repeat(n);

  it("keeps a code of 64 characters and leaves out one of 65", () => {
    expect(parseCatalogueTab(tab(row(code(64), "Demo"), row(code(65), "Demo")), "x").map((g) => g.code)).toEqual([code(64)]);
    expect(parseCourseSearch(search(course(code(64), "Demo"), course(code(65), "Demo"))).map((c) => c.code)).toEqual([code(64)]);
  });

  it("keeps a name of 200 characters and shortens one of 201", () => {
    expect(parseCatalogueTab(tab(row("DEMO1", text(200))), "x")[0].programme).toBe(text(200));
    expect(parseCatalogueTab(tab(row("DEMO2", text(201))), "x")[0]).toMatchObject({ name: text(200), programme: text(200) });
    expect(parseCourseSearch(search(course("DEM1.DT", text(201))))[0].name).toBe(text(200));
  });
});

describe("catalogueEdition", () => {
  it.each([
    // the Tallinn month decides, not the UTC one; the week is the one of the month's first day
    ["2026-11-30T21:59:59Z", "2026-11", "2026-10-26"], // 1 November 2026 is a Sunday
    ["2026-11-30T22:00:00Z", "2026-12", "2026-11-30"], // 1 December 00:00 in Tallinn (UTC+2)
    ["2026-12-15T12:00:00Z", "2026-12", "2026-11-30"], // the same catalogue all month
    ["2027-01-31T21:59:59Z", "2027-01", "2026-12-28"],
    ["2027-01-31T22:00:00Z", "2027-02", "2027-02-01"], // the spring semester starts: a new catalogue
    ["2027-08-31T20:59:59Z", "2027-08", "2027-07-26"],
    ["2027-08-31T21:00:00Z", "2027-09", "2027-08-30"], // the autumn semester (UTC+3)
    ["2026-12-31T22:00:00Z", "2027-01", "2026-12-28"], // the year edge
  ])("%s reads the catalogue of %s, asking ASIO for the week of %s", (instant, month, monday) => {
    expect(catalogueEdition(instant)).toEqual({ month, monday });
  });
});
