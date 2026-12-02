/**
 * Parsers for ASIO's guest-calendar pages (#21). The pages are invalid,
 * server-rendered HTML, and the data sits inside an `onclick` string, so a
 * strict regex is used. Anything unexpected throws a "layout" error rather
 * than return partial data.
 *
 * A booking looks like this (one per `<a>`; repeated across rooms):
 *   onclick="window.open('../kokvar/kal_selaus.php?func=kv_uusi&pvm=261109&tila=9001&varaus=1&…')">
 *   …<b>10:15 - 13:45<br/>DEM6001.DT Demo aine </b>…</a>
 * `pvm` is the Tallinn date. `tila` is only the booking's first room, so a
 * room page's bookings all belong to the page's room.
 */
import { addDays, tallinnToUtc, type LocalDate } from "./tallinn";
import { AsioError, type AsioBooking, type AsioRoom } from "./types";

const BOOKING =
  // The cap bounds a malformed page; the longest real booking is about 4,200
  // characters (a lecture listing many groups).
  /kal_selaus\.php\?func=kv_uusi&pvm=(\d{6})&tila=\d+&varaus=(\d+)[^>]*>([\s\S]{0,20000}?)<\/a>/g;
const MARKER = /kal_selaus\.php\?func=kv_uusi&pvm=/g;
/**
 * The booking's time is a text of its own, ended by a line break: "<b>08:15 -
 * 11:45<br/>" on group pages, "</div>10:15 - 13:45<br/>" on room pages. A
 * time-like text inside a course name is not it.
 */
const TIME = />\s*(\d{1,2}):([0-5]\d)\s*-\s*(\d{1,2}):([0-5]\d)\s*<br\s*\/?>/;
/** A course code such as "IFI6227.DT"; `\b` would not see Õ, Ä, Ö or Ü as letters. */
const COURSE = /(?<![\p{L}\d])[A-ZÕÄÖÜ]{2,4}\d{4}\.[A-Z]{2}(?![\p{L}\d])/gu;
/** ASIO's cancelled-event pseudo-rooms: "JÄÄB_ÄRA", "JÄÄB**ÄRA", "JÄÄB::ÄRA" and the like. */
const CANCELLED_ROOM = /JÄÄB[_*+:-]{1,2}ÄRA/;

const layout = (message: string) => new AsioError("layout", `Unexpected ASIO page: ${message}`);

/** "261109" → "2026-11-09". */
const localDate = (pvm: string) => `20${pvm.slice(0, 2)}-${pvm.slice(2, 4)}-${pvm.slice(4, 6)}`;

/** The bookings on a room's or a group's page for the week starting on `monday`. */
export function parseWeek(html: string, monday: LocalDate): AsioBooking[] {
  const first = monday.slice(2).replaceAll("-", "");
  if (!html.includes("ASIO EduERP") || !html.includes(`av=${first}`)) {
    throw layout(`not the calendar week of ${monday}`);
  }
  const last = addDays(monday, 6);
  const bookings = new Map<string, AsioBooking>();
  let matched = 0;

  for (const match of html.matchAll(BOOKING)) {
    const [whole, pvm, id, inner] = match;
    matched++;
    // A booking's rooms are listed inside its link (group pages) or right
    // after it in the same cell (room pages). A cancelled event sits in a
    // cancelled pseudo-room and is skipped (#21 Decisions).
    // The cell ends at the next <td> or </td>, even when it is never closed.
    const after = match.index + whole.length;
    const tail = html.slice(after, after + 2000);
    const cellEnd = tail.search(/<\/?td\b/i);
    const rest = cellEnd === -1 ? tail : tail.slice(0, cellEnd);
    if (CANCELLED_ROOM.test(inner) || CANCELLED_ROOM.test(rest)) continue;
    const date = localDate(pvm);
    if (date < monday || date > last) throw layout(`booking ${id} on ${date} is outside the week`);
    const time = TIME.exec(inner);
    if (!time) throw layout(`booking ${id} has no time`);
    // tallinnToUtc rejects anything past 24:00, such as 24:30 or 25:00.
    const [from, to] = [+time[1] * 60 + +time[2], +time[3] * 60 + +time[4]];
    const start = tallinnToUtc(date, from);
    const end = tallinnToUtc(date, to);
    const shown = `${time[1]}:${time[2]} - ${time[3]}:${time[4]}`;
    if (!start || !end || end <= start) throw layout(`booking ${id} has the time ${shown}`);
    const text = inner.replace(/<[^>]*>/g, " ");
    bookings.set(id, { id, start, end, courses: [...new Set(text.match(COURSE) ?? [])] });
  }

  if (matched !== (html.match(MARKER) ?? []).length) throw layout("a booking could not be read");
  return [...bookings.values()].sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

const ROOM = /[?&]ctila=(\d+)"\s+title="([^"]*)"[^>]*>([^<]+)<\/a>/g;

/**
 * Every physical room in ASIO's table of all rooms. The title is the room
 * type, "*" when usage restrictions apply, and the seats in brackets:
 * "Arvutiklass* (35)". Online ("e-õpe …", "Moodle keskkonnas") and
 * cancelled-event ("Sündmus jääb ära/Cancelled") pseudo-rooms are left out
 * (#21 Decisions). Bookings in online rooms still count on group pages.
 */
export function parseRoomList(html: string): AsioRoom[] {
  const rooms = new Map<string, AsioRoom>();
  for (const [, id, title, code] of html.matchAll(ROOM)) {
    const online = /^e-õpe\b/.test(title) || /moodle/i.test(`${title} ${code}`);
    if (online || CANCELLED_ROOM.test(code)) continue;
    const seats = /\((\d+)\)\s*$/.exec(title);
    rooms.set(id, {
      id,
      code: code.trim(),
      capacity: seats && +seats[1] > 0 ? +seats[1] : null,
      restricted: title.includes("*"),
    });
  }
  if (rooms.size === 0) throw layout("no rooms in the room list");
  return [...rooms.values()];
}

/** ASIO's room class filter links ("Ressursi klass"): `laji=<class>||%`, without a room id. */
const ROOM_CLASS = /[?&]laji=(?!%25)([^"&]+?)%7C%7C%25&(?:amp;)?guest=[^"]*"\s*>([^<]+)<\/a>/g;

/** One of ASIO's room classes (#68): its name ("ARV", "ÜLD") and the value of its `laji` URL parameter. */
export type AsioRoomClass = { name: string; param: string };

/**
 * The room classes a room-list page links to, in page order (#68,
 * `docs/asio/room-classes.md`). "Kõik ruumid" (all rooms) is not a class.
 */
export function parseRoomClasses(html: string): AsioRoomClass[] {
  const classes = new Map<string, AsioRoomClass>();
  for (const [, param, text] of html.matchAll(ROOM_CLASS)) {
    const name = text.replace(/&nbsp;/g, " ").trim();
    if (!classes.has(name)) classes.set(name, { name, param });
  }
  return [...classes.values()];
}

/**
 * The ids of the rooms a class's room-list page lists (#68). A class may list
 * none (RAK did on 2026-12-01), so an empty page is fine as long as it is a
 * room-list page, which its class links show.
 */
export function parseRoomClassPage(html: string): string[] {
  if (parseRoomClasses(html).length === 0) throw layout("no room class links on a room class page");
  return [...new Set([...html.matchAll(ROOM)].map(([, id]) => id))];
}
