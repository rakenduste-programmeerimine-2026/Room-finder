/**
 * ASIO bookings → the matching's input (#23). Pure functions: no fetching.
 */
import type { AsioBooking } from "@/lib/asio/types";
import type { Interval, MatchClass } from "@/lib/matching/types";

/**
 * The classes a curriculum's bookings give (#23 Decisions and Unconfirmed decisions):
 * - without chosen courses (null or empty: "the whole curriculum", data model 5.2),
 *   every booking counts, without a course;
 * - with chosen courses, a booking counts once per chosen code it lists, a
 *   booking without any code counts without a course ("keep them"), and a
 *   booking whose codes are all unchosen is dropped. Codes match exactly.
 * A booking listed on several of the curriculum's groups counts once.
 */
export function curriculumClasses(bookings: AsioBooking[], chosen: string[] | null): MatchClass[] {
  const courses = chosen && chosen.length > 0 ? new Set(chosen) : null;
  const seen = new Set<string>();
  const classes: MatchClass[] = [];
  for (const booking of bookings) {
    if (seen.has(booking.id)) continue;
    seen.add(booking.id);
    const interval = { start: booking.start, end: booking.end };
    if (courses === null || booking.courses.length === 0) {
      classes.push(interval);
      continue;
    }
    for (const course of booking.courses) {
      if (courses.has(course)) classes.push({ ...interval, course });
    }
  }
  return classes;
}

/** A room's busy times: every booking, whatever it is for. */
export function roomBusy(bookings: AsioBooking[]): Interval[] {
  return bookings.map(({ start, end }) => ({ start, end }));
}
