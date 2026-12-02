/**
 * ASIO's room classes in the room sync (#68, `docs/asio/room-classes.md`):
 * which class each room is in, and what a class means for the catalogue.
 * Server code only.
 */
import { roomClassUrl } from "@/lib/asio/http";
import { parseRoomClasses, parseRoomClassPage } from "@/lib/asio/parse";
import type { Complexity } from "@/lib/matching/types";

/** What a room class sets on its rooms at each sync. */
export type ClassRule = {
  /** The class's acquisition complexity, or null: not written, the team sets it by hand. */
  complexity: Complexity | null;
  /** ASIO marks the class "*": its rooms have usage restrictions. */
  restricted: boolean;
  /** False: the class's places are not university rooms and are not synced. */
  synced: boolean;
};

const restrictedOwner: ClassRule = { complexity: "contact_owner", restricted: true, synced: true };

/**
 * The default rules; admins edit them through #74's actions, and the sync reads them from its store
 * (`classRules()`). PLACEHOLDER(#69): the Supabase store returns these until `room_class_rules` exists.
 * #68 Decisions: "the suggestions are fine but leave them editable in the admin panel"; ARV needs
 * institute permission; VÄLIS: "Do not sync them". A class not listed here sets nothing.
 */
export const DEFAULT_CLASS_RULES: Record<string, ClassRule> = {
  ARV: { complexity: "institute_permission", restricted: true, synced: true },
  NOU: restrictedOwner,
  RAK: restrictedOwner,
  SPE: restrictedOwner,
  ÜLD: restrictedOwner,
  VÄLIS: { complexity: null, restricted: true, synced: false },
};

const UNRULED: ClassRule = { complexity: null, restricted: false, synced: true };

export const ruleFor = (rules: Record<string, ClassRule>, asioClass: string | null): ClassRule =>
  (asioClass !== null && rules[asioClass]) || UNRULED;

/** Constants open to change (#68 Unconfirmed decisions, performance analysis 2026-12-01). */
export const CLASS_FETCH = {
  /** Between two class pages: one at a time, never a burst. */
  gapMs: 1_500,
  /**
   * No new class page starts after this; a page already started may still take its timeout and
   * retry (up to about 30 s more). Pages not read keep their rooms' previous class.
   */
  limitMs: 60_000,
  /** Classes the sync cannot do without when no rules say otherwise: it must know which places to leave out. */
  required: ["VÄLIS"],
};

export class RoomClassError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoomClassError";
  }
}

/**
 * The class of every room the class pages list, read one page at a time.
 * `complete` is false when a page could not be read (a failure or the time
 * limit): rooms missing from `classOf` then keep their previous class. A room
 * listed under two classes is left out of `classOf` too. Throws when a
 * required class's page cannot be read, or the room list links to no classes.
 */
export async function readRoomClasses(
  fetchPage: (url: string) => Promise<string>,
  roomListHtml: string,
  options: { sleep?: (ms: number) => Promise<void>; now?: () => number; log?: (message: string) => void; required?: string[] } = {},
): Promise<{ classOf: Map<string, string>; complete: boolean }> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const log = options.log ?? ((message: string) => console.warn(message));
  const requiredClasses = options.required ?? CLASS_FETCH.required;

  const classes = parseRoomClasses(roomListHtml);
  if (classes.length === 0) throw new RoomClassError("The room list links to no room classes");
  // Required classes first, so the time limit never skips them.
  classes.sort((a, b) => Number(requiredClasses.includes(b.name)) - Number(requiredClasses.includes(a.name)));

  const deadline = now() + CLASS_FETCH.limitMs;
  const classOf = new Map<string, string>();
  const twice = new Set<string>();
  let complete = true;
  for (const [index, roomClass] of classes.entries()) {
    const required = requiredClasses.includes(roomClass.name);
    if (index > 0) await sleep(CLASS_FETCH.gapMs);
    if (!required && now() >= deadline) {
      log(`Room classes: time limit reached before ${roomClass.name}; its rooms keep their class`);
      complete = false;
      continue;
    }
    let ids: string[];
    try {
      ids = parseRoomClassPage(await fetchPage(roomClassUrl(roomClass.param)));
    } catch (error) {
      if (required) throw new RoomClassError(`The ${roomClass.name} page could not be read: ${(error as Error).message}`);
      log(`Room classes: ${roomClass.name} could not be read (${(error as Error).message}); its rooms keep their class`);
      complete = false;
      continue;
    }
    for (const id of ids) {
      if (classOf.has(id) && classOf.get(id) !== roomClass.name) twice.add(id);
      else classOf.set(id, roomClass.name);
    }
  }
  for (const id of twice) {
    log(`Room classes: room ${id} is listed under two classes; it keeps its class`);
    classOf.delete(id);
  }
  return { classOf, complete: complete && twice.size === 0 };
}
