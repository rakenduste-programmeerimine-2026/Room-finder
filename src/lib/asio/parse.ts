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
const TIME = /\b(\d{1,2}):([0-5]\d)\s*-\s*(\d{1,2}):([0-5]\d)\b/;
const COURSE = /\b[A-ZÕÄÖÜ]{2,4}\d{4}\.[A-Z]{2}\b/;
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
    const after = match.index + whole.length;
    const cellEnd = html.indexOf("</td>", after);
    const rest = html.slice(after, cellEnd === -1 ? after : Math.min(cellEnd, after + 2000));
    if (CANCELLED_ROOM.test(inner) || CANCELLED_ROOM.test(rest)) continue;
    const date = localDate(pvm);
    if (date < monday || date > last) throw layout(`booking ${id} on ${date} is outside the week`);
    const text = inner.replace(/<[^>]*>/g, " ");
    const time = TIME.exec(text);
    if (!time) throw layout(`booking ${id} has no time`);
    // tallinnToUtc rejects anything past 24:00, such as 24:30 or 25:00.
    const [from, to] = [+time[1] * 60 + +time[2], +time[3] * 60 + +time[4]];
    const start = tallinnToUtc(date, from);
    const end = tallinnToUtc(date, to);
    if (!start || !end || end <= start) throw layout(`booking ${id} has the time ${time[0]}`);
    bookings.set(id, { id, start, end, course: COURSE.exec(text)?.[0] ?? null });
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
