/**
 * A room's effective booking type, restriction and activity, computed when rooms are read, so a
 * saved class rule applies at once (#74 Decisions: "Immediately"). The database view of #69 must
 * give the same answers; `effective.test.ts` is the table both follow.
 */
import type { Complexity } from "@/lib/matching/types";
import { ruleFor, type ClassRule } from "./classes";

/** What is stored about a room: ASIO's facts, the team's hand-set value and an admin's overrides. */
export type StoredRoom = {
  /** ASIO's room class, or null when unknown (#68). */
  asioClass: string | null;
  /** The room's own "*" in ASIO (`rooms.asio_restricted`, #69). */
  ownRestricted: boolean;
  /** False when ASIO no longer lists the room (#53). */
  active: boolean;
  /** The team's hand-set value (`rooms.complexity`), used where neither an override nor the class sets one. */
  handComplexity: Complexity;
  /** An admin's override, or null: none. */
  complexityOverride: Complexity | null;
  /** An admin's override, or null: none. It can never lift ASIO's own "*". */
  restrictedOverride: boolean | null;
};

export type EffectiveRoom = { complexity: Complexity; restricted: boolean; active: boolean };

/**
 * #74 Decisions: "Override, but ASIO's * stays" and "Editable for all" (synced).
 * - booking type: the override, else the class rule's, else the hand-set value;
 * - restricted: ASIO's own "*", or else the override, else the class rule's;
 * - active: listed by ASIO and its class is synced. A class without a rule sets nothing and is synced.
 */
export function effectiveRoom(room: StoredRoom, rules: Record<string, ClassRule>): EffectiveRoom {
  const rule = ruleFor(rules, room.asioClass);
  return {
    complexity: room.complexityOverride ?? rule.complexity ?? room.handComplexity,
    restricted: room.ownRestricted || (room.restrictedOverride ?? rule.restricted),
    active: room.active && rule.synced,
  };
}
