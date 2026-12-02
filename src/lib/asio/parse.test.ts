// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseRoomClasses, parseRoomClassPage, parseRoomList, parseWeek } from "./parse";

// Synthetic fixtures (#21 Decisions: "Synthetic only"): ASIO's markup, made-up DEMO- content.
const yymmdd = (date: string) => date.slice(2).replaceAll("-", "");

function booking(o: { date: string; time: string; id: string; room?: string; text?: string; groups?: number; after?: string }) {
  const tooltip = Array.from(
    { length: o.groups ?? 1 },
    (_, i) => `<font onmouseover="return overlib('<div align=&quot;center&quot;><b>DEMO õppekava ${i}</b></div>', WIDTH, 250, ABOVE, CENTER);" onmouseout="return nd();">DEMO-${i}</font>`,
  ).join(", ");
  return `<td rowspan="8" bgcolor="#ff9090" width="85" class="clear cvar cmb cmbp" data-ids="${o.id}">
<table cellspacing="0"  border="0" cellpadding="2" width="85"><tr><td style="font-size:10px;">
<span><table class=vtbl wg=210 width="100%" bgcolor="#CCFFCC"><tr><td><span><div><a  href="javascript:void(null);" onclick="window.open('../kokvar/kal_selaus.php?func=kv_uusi&pvm=${yymmdd(o.date)}&tila=${o.room ?? "9001"}&varaus=${o.id}&blokit=&guest=intranet%2Ftu&minimal=1&lang=est&ss_ttkal=&guest=intranet%2Ftu&rz=1','','width=900,height=720');"><font color="#404060"><b>${tooltip}: ${o.text ?? "DEM6001.DT Demo aine"}</b><br/>${o.time}<br/></font></a>${o.after ?? "DEMO-101,<br/>DEMO-102"}<br/>Demo Õppejõud</span></td></tr></table></span></td></tr></table></td>`;
}

const page = (monday: string, ...cells: string[]) => {
  const sunday = new Date(Date.parse(monday) + 6 * 86_400_000).toISOString().slice(0, 10);
  return `<html><head><title>ASIO EduERP v15.50</title></head><body>
<a href="/asio/kalenterit2/index.php?kt=lk&av=${yymmdd(monday)}${yymmdd(sunday)}${yymmdd(monday)}&guest=intranet%2Ftu">x</a>
<table class="cal">${cells.join("\n")}</table></body></html>`;
};

describe("parseWeek", () => {
  it("reads the date, Tallinn times as UTC, the id and the course", () => {
    const html = page("2026-11-09", booking({ date: "2026-11-09", time: "10:15 - 13:45", id: "1" }));
    expect(parseWeek(html, "2026-11-09")).toEqual([
      { id: "1", start: "2026-11-09T08:15:00Z", end: "2026-11-09T11:45:00Z", courses: ["DEM6001.DT"] },
    ]);
  });

  it("keeps a booking without a course code, with off-grid times", () => {
    const html = page("2026-11-09", booking({ date: "2026-11-12", time: "9:00 - 21:00", id: "2", text: "Demo konverents" }));
    expect(parseWeek(html, "2026-11-09")).toEqual([
      { id: "2", start: "2026-11-12T07:00:00Z", end: "2026-11-12T19:00:00Z", courses: [] },
    ]);
  });

  it("keeps two bookings at the same time, sorted, and a booking listing many groups", () => {
    const html = page(
      "2026-11-09",
      booking({ date: "2026-11-10", time: "12:15 - 15:45", id: "20", groups: 40 }),
      booking({ date: "2026-11-09", time: "12:15 - 15:45", id: "11" }),
      booking({ date: "2026-11-09", time: "12:15 - 15:45", id: "10", room: "9002" }), // another first room
    );
    expect(parseWeek(html, "2026-11-09").map((b) => b.id)).toEqual(["10", "11", "20"]);
  });

  it("reads a booking that appears twice once", () => {
    const cell = booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1" });
    expect(parseWeek(page("2026-11-09", cell, cell), "2026-11-09")).toHaveLength(1);
  });

  it("skips a cancelled event, whether its room is listed after the link (room page) or in it (group page)", () => {
    const html = page(
      "2026-11-09",
      booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1", after: "JÄÄB_ÄRA" }),
      groupBooking({ date: "2026-11-09", time: "12:15 - 13:45", id: "2", room: "JÄÄB**ÄRA" }),
      booking({ date: "2026-11-09", time: "14:15 - 15:45", id: "3", after: "DEMO-101,<br/>JÄÄB::ÄRA" }),
      booking({ date: "2026-11-09", time: "16:15 - 17:45", id: "4", text: "DEM6001.DT Jääb ära kohtumine" }),
    );
    expect(parseWeek(html, "2026-11-09").map((b) => b.id)).toEqual(["4"]);
  });

  it("returns an empty week", () => {
    expect(parseWeek(page("2026-10-26"), "2026-10-26")).toEqual([]);
  });

  it("converts across the autumn change (Sunday 2026-10-25)", () => {
    const html = page(
      "2026-10-19",
      booking({ date: "2026-10-24", time: "10:15 - 11:45", id: "1" }),
      booking({ date: "2026-10-25", time: "10:15 - 11:45", id: "2" }),
    );
    expect(parseWeek(html, "2026-10-19").map((b) => b.start)).toEqual([
      "2026-10-24T07:15:00Z", // summer time, UTC+3
      "2026-10-25T08:15:00Z", // winter time, UTC+2
    ]);
  });

  it("converts across the spring change (Sunday 2027-03-28) and a booking ending at midnight", () => {
    const html = page(
      "2027-03-22",
      booking({ date: "2027-03-27", time: "22:00 - 24:00", id: "1" }),
      booking({ date: "2027-03-28", time: "10:15 - 11:45", id: "2" }),
    );
    expect(parseWeek(html, "2027-03-22")).toMatchObject([
      { start: "2027-03-27T20:00:00Z", end: "2027-03-27T22:00:00Z" },
      { start: "2027-03-28T07:15:00Z", end: "2027-03-28T08:45:00Z" },
    ]);
  });

  it.each([
    ["another week's page", page("2026-11-16"), "Unexpected ASIO page: not the calendar week of 2026-11-09"],
    ["a page that is not ASIO", "<html>Service unavailable</html>", "not the calendar week"],
    ["a booking on the next Monday", page("2026-11-09", booking({ date: "2026-11-16", time: "10:15 - 11:45", id: "1" })), "outside the week"],
    ["a booking on the Sunday before", page("2026-11-09", booking({ date: "2026-11-08", time: "10:15 - 11:45", id: "1" })), "outside the week"],
    ["a booking without a time", page("2026-11-09", booking({ date: "2026-11-09", time: "kogu päev", id: "1" })), "has no time"],
    ["minutes over 59", page("2026-11-09", booking({ date: "2026-11-09", time: "10:75 - 11:45", id: "1" })), "has no time"],
    ["an end past midnight", page("2026-11-09", booking({ date: "2026-11-09", time: "22:00 - 24:30", id: "1" })), "has the time 22:00 - 24:30"],
    ["an hour of 25", page("2026-11-09", booking({ date: "2026-11-09", time: "25:00 - 25:30", id: "1" })), "has the time"],
    ["an end before the start", page("2026-11-09", booking({ date: "2026-11-09", time: "13:45 - 10:15", id: "1" })), "has the time 13:45 - 10:15"],
    ["an empty booking", page("2026-11-09", booking({ date: "2026-11-09", time: "10:15 - 10:15", id: "1" })), "has the time 10:15 - 10:15"],
    ["a booking link that is never closed", page("2026-11-09", booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1" }).replace("</a>", "")), "could not be read"],
  ])("rejects %s", (_, html, message) => {
    expect(() => parseWeek(html, "2026-11-09")).toThrow(message);
  });

  it("reads the week's first and last minute: Monday 00:00 and Sunday 24:00", () => {
    const html = page(
      "2026-11-09",
      booking({ date: "2026-11-09", time: "00:00 - 01:30", id: "1" }),
      booking({ date: "2026-11-15", time: "22:30 - 24:00", id: "2" }),
    );
    expect(parseWeek(html, "2026-11-09")).toMatchObject([
      { start: "2026-11-08T22:00:00Z", end: "2026-11-08T23:30:00Z" },
      { start: "2026-11-15T20:30:00Z", end: "2026-11-15T22:00:00Z" },
    ]);
  });

  it("reads a booking text just under the length cap, and not one over it", () => {
    const cell = (padding: number) =>
      booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1" }).replace("</a>", " ".repeat(padding) + "</a>");
    // The text between the link's ">" and "</a>" may be at most 20,000 characters.
    const textLength = (html: string) => html.slice(html.indexOf("');\">") + 5, html.indexOf("</a>")).length;
    const room = 20_000 - textLength(cell(0));
    expect(textLength(cell(room))).toBe(20_000);
    expect(parseWeek(page("2026-11-09", cell(room)), "2026-11-09")).toHaveLength(1);
    expect(() => parseWeek(page("2026-11-09", cell(room + 1)), "2026-11-09")).toThrow("could not be read");
  });

  it("rejects a time skipped by the spring change", () => {
    const html = page("2027-03-22", booking({ date: "2027-03-28", time: "03:15 - 04:45", id: "1" }));
    expect(() => parseWeek(html, "2027-03-22")).toThrow("has the time 03:15 - 04:45");
  });
});

const roomLink = (id: string, title: string, code: string) =>
  `<td><a href="/asio/kalenterit2/index.php?kt=tila&amp;av=261123261129261129&amp;laji=%25%7C%7C%25&amp;guest=intranet%2Ftu&amp;lang=est&amp;ss_ttkal=&ctila=${id}" title="${title}"  class="l_browsing" >${code}</a><small title="Ruumi mahutavus"> [35]</small></td>`;

describe("parseRoomList", () => {
  const html = [
    roomLink("1", "Arvutiklass* (35)", "DEMO-406"),
    roomLink("2", "Seminariruum (25)", "DEMO-006"),
    roomLink("3", "Ruum*", "DEMO-046"),
    roomLink("4", "Auditoorium (0)", "DEMO-000"),
    roomLink("5", "e-õpe Demo instituut", "e-DEMO"),
    roomLink("6", "Sündmus jääb ära/Cancelled", "JÄÄB_ÄRA"),
    roomLink("7", "Sündmus jääb ära/Cancelled", "JÄÄB**ÄRA"),
    roomLink("8", "Moodle keskkonnas", "Moodle-kk"),
    roomLink("9", "Moodle keskkonnas", "Moodle-kk."),
    roomLink("1", "Arvutiklass* (35)", "DEMO-406"), // listed twice
  ].join("\n");

  it("reads the code, the seats and the restriction mark, and leaves out online (e-learning, Moodle) and cancelled rooms", () => {
    expect(parseRoomList(html)).toEqual([
      { id: "1", code: "DEMO-406", capacity: 35, restricted: true },
      { id: "2", code: "DEMO-006", capacity: 25, restricted: false },
      { id: "3", code: "DEMO-046", capacity: null, restricted: true }, // unknown, not 0 (#49)
      { id: "4", code: "DEMO-000", capacity: null, restricted: false },
    ]);
  });

  it("rejects a page without rooms", () => {
    expect(() => parseRoomList("<html>ASIO EduERP</html>")).toThrow("no rooms");
  });
});

/** A group page's booking, as real group pages show it: time first, the room inside the link. */
function groupBooking(o: { date: string; time: string; id: string; text?: string; room?: string }) {
  return `<td rowspan="8" class="clear cvar cmb cmbp" data-ids="${o.id}"><table><tr><td><span><table class=vtbl wg=210><tr><td><span><div><a  href="javascript:void(null);" onclick="window.open('../kokvar/kal_selaus.php?func=kv_uusi&pvm=${yymmdd(o.date)}&tila=9001&varaus=${o.id}&blokit=&guest=intranet%2Ftu&rz=1','','width=900');"><font color="#404060"><b>${o.time}<br/>${o.text ?? "DEM6001.DT Demo aine"} </b><br/>${o.room ?? "DEMO-101"} <br/></font></a></div></b>Demo Õppejõud </span></td></tr></table></span></td></tr></table></td>`;
}

describe("parseWeek, cases found by the test audit", () => {
  it.each([
    ["ÕIG1234.DT Demo õigus", ["ÕIG1234.DT"]],
    ["ÄRI6001.YM Demo äri", ["ÄRI6001.YM"]],
    ["ÖKO6001.LT Demo", ["ÖKO6001.LT"]],
    ["ÜLD6001.HT Demo", ["ÜLD6001.HT"]],
    ["DT6001.DT kahetäheline", ["DT6001.DT"]],
    ["ABCDE1234.DT viis tähte", []],
    ["DEM6001.dt väiketähed", []],
    ["xDEM6001.DT kleebitud", []],
    // A shared lecture: every code, in page order, each once.
    ["DEM6002.DT Demo / DEM6001.YM Demo (ühine loeng)", ["DEM6002.DT", "DEM6001.YM"]],
    ["DEM6001.DT, DEM6003.DT ja DEM6001.DT", ["DEM6001.DT", "DEM6003.DT"]],
  ])("reads the courses of %j as %j", (text, courses) => {
    const html = page("2026-11-09", booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1", text }));
    expect(parseWeek(html, "2026-11-09")[0].courses).toEqual(courses);
  });

  it("reads the courses of a shared lecture on a group page too", () => {
    const html = page("2026-11-09", groupBooking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1", text: "DEM6001.DT Demo, DEM6002.HT Demo" }));
    expect(parseWeek(html, "2026-11-09")[0].courses).toEqual(["DEM6001.DT", "DEM6002.HT"]);
  });

  it("takes the time from its own line, not from the course name", () => {
    const html = page(
      "2026-11-09",
      booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1", text: "DEM6001.DT Demo 9:00-9:30 seminar" }),
      groupBooking({ date: "2026-11-10", time: "12:15 - 13:45", id: "2", text: "DEM6002.DT Demo 8:00 - 8:30 loeng" }),
    );
    expect(parseWeek(html, "2026-11-09")).toMatchObject([
      { id: "1", start: "2026-11-09T08:15:00Z", end: "2026-11-09T09:45:00Z" },
      { id: "2", start: "2026-11-10T10:15:00Z", end: "2026-11-10T11:45:00Z" },
    ]);
  });

  it("reads a time written without spaces", () => {
    const html = page("2026-11-09", groupBooking({ date: "2026-11-09", time: "10:15-11:45", id: "1" }));
    expect(parseWeek(html, "2026-11-09")).toMatchObject([{ start: "2026-11-09T08:15:00Z" }]);
  });

  it("skips a cancelled room listed after the link even when the cell is never closed", () => {
    const cell = booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1", after: "JÄÄB_ÄRA" }).replace(/<\/td>/g, "");
    expect(parseWeek(page("2026-11-09", cell), "2026-11-09")).toEqual([]);
  });

  it("does not take the next booking's cancelled room for this one", () => {
    const html = page(
      "2026-11-09",
      booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1" }).replace(/<\/td>/g, ""),
      booking({ date: "2026-11-09", time: "12:15 - 13:45", id: "2", after: "JÄÄB_ÄRA" }),
    );
    expect(parseWeek(html, "2026-11-09").map((b) => b.id)).toEqual(["1"]);
  });
});

/** All ten cancelled-event room codes in ASIO's room list (29.11.2026). */
const CANCELLED = ["JÄÄB_ÄRA", "JÄÄB__ÄRA", "JÄÄB*ÄRA", "JÄÄB**ÄRA", "JÄÄB+ÄRA", "JÄÄB++ÄRA", "JÄÄB-ÄRA", "JÄÄB--ÄRA", "JÄÄB:ÄRA", "JÄÄB::ÄRA"];

describe("cancelled and online rooms, cases found by the test audit", () => {
  it.each(CANCELLED)("skips a booking in %s on a room page and on a group page", (code) => {
    const html = page(
      "2026-11-09",
      booking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1", after: code }),
      groupBooking({ date: "2026-11-09", time: "12:15 - 13:45", id: "2", room: code }),
      groupBooking({ date: "2026-11-09", time: "14:15 - 15:45", id: "3" }),
    );
    expect(parseWeek(html, "2026-11-09").map((b) => b.id)).toEqual(["3"]);
  });

  it.each(CANCELLED)("leaves %s out of the room list", (code) => {
    const html = roomLink("1", "Sündmus jääb ära/Cancelled", code) + roomLink("2", "Seminariruum (20)", "DEMO-1");
    expect(parseRoomList(html).map((r) => r.code)).toEqual(["DEMO-1"]);
  });

  it("keeps a code that only looks cancelled", () => {
    const html = page("2026-11-09", groupBooking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1", room: "JÄÄB___ÄRA" }));
    expect(parseWeek(html, "2026-11-09")).toHaveLength(1);
  });

  it("skips a cancelled booking before checking it, even one without a time", () => {
    const html = page("2026-11-09", booking({ date: "2026-11-09", time: "kogu päev", id: "1", after: "JÄÄB_ÄRA" }));
    expect(parseWeek(html, "2026-11-09")).toEqual([]);
  });

  it("keeps bookings in online rooms on group pages: they are still classes", () => {
    const html = page(
      "2026-11-09",
      groupBooking({ date: "2026-11-09", time: "10:15 - 11:45", id: "1", room: "e-DEMO" }),
      groupBooking({ date: "2026-11-09", time: "12:15 - 13:45", id: "2", room: "Moodle-kk" }),
    );
    expect(parseWeek(html, "2026-11-09").map((b) => b.id)).toEqual(["1", "2"]);
  });

  it.each([
    ["e-õpe Demo instituut", "e-DEMO", false],
    ["Moodle keskkonnas", "Moodle-kk:", false],
    ["Seminariruum (20)", "Moodle-kk", false], // Moodle only in the code
    ["Moodle keskkonnas", "DEMO-ONLINE", false], // Moodle only in the title
    ["Seminariruum e-õpe jaoks (20)", "DEMO-2", true], // "e-õpe" not at the start
    ["Muuseum", "DEMO-KUMU", true], // off-campus stays (#21 Decisions)
    ["Õppekäik", "Õppekäik", true], // field trip stays
  ])("title %j, code %j is kept: %s", (title, code, kept) => {
    const html = roomLink("1", title, code) + roomLink("9", "Seminariruum (20)", "DEMO-9");
    expect(parseRoomList(html).some((r) => r.id === "1")).toBe(kept);
  });

  it("rejects a room list with only pseudo-rooms", () => {
    const html = roomLink("1", "e-õpe Demo", "e-DEMO") + roomLink("2", "Moodle keskkonnas", "Moodle-kk") + roomLink("3", "Sündmus jääb ära/Cancelled", "JÄÄB_ÄRA");
    expect(() => parseRoomList(html)).toThrow("no rooms");
  });

  it.each([
    ["Seminariruum (1)", 1, false],
    ["Arvutiklass* (35)", 35, true],
    ["Ruum*", null, true],
    ["", null, false],
    ["Auditoorium (0)", null, false],
  ])("title %j → capacity %s, restricted %s", (title, capacity, restricted) => {
    expect(parseRoomList(roomLink("1", title, "DEMO-1"))).toEqual([{ id: "1", code: "DEMO-1", capacity, restricted }]);
  });
});

describe("Tallinn times on a page, cases found by the test audit", () => {
  it("reads 02:30–03:30 on the autumn change day as the earlier instants: 60 minutes", () => {
    const html = page("2026-10-19", groupBooking({ date: "2026-10-25", time: "02:30 - 03:30", id: "1" }));
    expect(parseWeek(html, "2026-10-19")).toMatchObject([{ start: "2026-10-24T23:30:00Z", end: "2026-10-25T00:30:00Z" }]);
  });

  it.each([
    ["2026-10-19", "2026-10-25", "03:30 - 03:15"],
    ["2026-11-09", "2026-11-09", "24:00 - 24:30"],
  ])("rejects %s week's %s at %s", (monday, date, time) => {
    expect(() => parseWeek(page(monday, groupBooking({ date, time, id: "1" })), monday)).toThrow("has the time");
  });
});

/** A room class link of a room-list page's menu, as ASIO writes it. */
const classLink = (param: string, text: string) =>
  `<a href="/asio/kalenterit2/index.php?kt=tila&av=261130261206261201&laji=${param}%7C%7C%25&guest=intranet%2Ftu&lang=est&ss_ttkal=" >${text}</a>`;
const classMenu = [
  classLink("ARV", "ARV"),
  classLink("AUD10-20", "AUD10-20"),
  classLink("%DCLD", "ÜLD"),
  classLink("V%C4LIS", "VÄLIS"),
  `<a href="/asio/kalenterit2/index.php?kt=tila&av=261130261206261201&laji=%||%&guest=intranet%2Ftu&lang=est&ss_ttkal=" >Kõik&nbsp;ruumid</a>`,
].join("\n");

describe("parseRoomClasses", () => {
  it("reads every class with its URL value, but not 'Kõik ruumid' or the room links", () => {
    expect(parseRoomClasses(`${classMenu}\n${classMenu}\n${roomLink("1", "Arvutiklass* (35)", "DEMO-406")}`)).toEqual([
      { name: "ARV", param: "ARV" },
      { name: "AUD10-20", param: "AUD10-20" },
      { name: "ÜLD", param: "%DCLD" },
      { name: "VÄLIS", param: "V%C4LIS" },
    ]);
  });

  it("skips the encoded 'all rooms' link", () => {
    expect(parseRoomClasses(classLink("%25", "Kõik ruumid"))).toEqual([]);
  });

  it("finds none on a page that is not a room list", () => {
    expect(parseRoomClasses("<html>ASIO EduERP</html>")).toEqual([]);
  });
});

describe("parseRoomClassPage", () => {
  it("reads the ids of the class's rooms, each once", () => {
    const html = [classMenu, roomLink("8320", "Arvutiklass* (35)", "A-406"), roomLink("3192", "Arvutiklass (20)", "S-338"), roomLink("8320", "Arvutiklass* (35)", "A-406")].join("\n");
    expect(parseRoomClassPage(html)).toEqual(["8320", "3192"]);
  });

  it("accepts a class with no rooms (RAK on 2026-12-01)", () => {
    expect(parseRoomClassPage(classMenu)).toEqual([]);
  });

  it("rejects a page without the class menu, so a changed layout never looks like an empty class", () => {
    expect(() => parseRoomClassPage("<html>ASIO EduERP</html>")).toThrow("no room class links");
  });
});
