import type { UtcInstant } from "@/app/_lib/time/tallinn";
import type { Complexity } from "./ports";

/**
 * The admin panel's port (#73). Only `/admin` uses it, so it is kept apart from `ports.ts`. The
 * methods follow the backend's admin Server Actions (#74), plus the access check and the
 * next-semester warning date (#20). A method that fails throws an Error with an Estonian message.
 */

/** Whether this browser may use the panel; if not, the backend's reason, such as no admin rights. */
export type AdminAccess = { open: true } | { open: false; reason: string };

/** A room as the panel shows it: the values in force next to the admin's overrides (#74). */
export type AdminRoom = {
  code: string;
  asioClass: string | null;
  /** The admin's capacity, else ASIO's, else null: unknown. */
  capacity: number | null;
  capacityOverride: number | null;
  complexity: Complexity;
  complexityOverride: Complexity | null;
  restricted: boolean;
  /** ASIO's own "*", which no override lifts (#74 Decisions: "Override, but ASIO's * stays"). */
  ownRestricted: boolean;
  restrictedOverride: boolean | null;
  /** False when ASIO no longer lists the room or its class is not synced: searches leave it out. */
  active: boolean;
};

/** What a room class gives its rooms (#68). */
export type ClassRule = {
  /** The class's booking difficulty, or null: the sync does not set it. */
  complexity: Complexity | null;
  restricted: boolean;
  /** False: the class's places are not university rooms and are not synced. */
  synced: boolean;
};

/** An admin's per-room overrides; null clears one, so the class rule (or the hand-set value) applies. */
export type RoomOverrides = { complexity: Complexity | null; restricted: boolean | null };

/** A new event type used by at least 2 users, waiting for an admin (#87). */
export type QueuedEventType = { eventType: string; users: number };

export type EventTypeDecision = "approved" | "rejected";

export interface Admin {
  access(): Promise<AdminAccess>;
  /** Every room, by code. */
  rooms(): Promise<AdminRoom[]>;
  /** A whole number from 1 to 10 000, or null to clear it (#49 Decisions: "Admin only (Recommended)"). */
  setRoomCapacity(code: string, capacity: number | null): Promise<void>;
  setRoomOverrides(code: string, overrides: RoomOverrides): Promise<void>;
  /** One rule per class ASIO lists. */
  classRules(): Promise<Record<string, ClassRule>>;
  saveClassRule(asioClass: string, rule: ClassRule): Promise<void>;
  /** Most users first. */
  eventTypeQueue(): Promise<QueuedEventType[]>;
  /** Cannot be undone (#74 Unconfirmed decisions). */
  decideEventType(eventType: string, decision: EventTypeDecision): Promise<void>;
  /** The first day that gets the next-semester warning, as its Tallinn midnight, or null: the fallback rule (#20). */
  warnFrom(): Promise<UtcInstant | null>;
  setWarnFrom(at: UtcInstant | null): Promise<void>;
}
