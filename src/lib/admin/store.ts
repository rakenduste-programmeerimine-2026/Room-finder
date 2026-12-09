/**
 * What the admin Server Actions (#74) need from storage: the port. The Supabase
 * adapter (`supabase-store.ts`) works on #72 (`is_admin()`), #69 (room class
 * rules, overrides, `rooms_effective`), #82 (the warning date) and #87 (event
 * type reviews); `createMemoryAdminStore` stands in for tests, and
 * `adminStoreContract` is what both must pass.
 */
import type { Complexity, UtcInstant } from "@/lib/matching/types";
import type { ClassRule } from "@/lib/rooms/classes";
import { effectiveRoom, type StoredRoom } from "@/lib/rooms/effective";

/** An event type waiting for an admin (#87): used by at least 2 users, not seeded, not decided. */
export type QueuedEventType = {
  /** The spelling users typed most often; which one wins a tie is up to the adapter. */
  eventType: string;
  /** How many different users used it. */
  users: number;
};

export type EventTypeDecision = "approved" | "rejected";

/** A room as the admin panel shows it: effective values (`effectiveRoom`) next to the overrides. */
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
  active: boolean;
};

/** An admin's per-room overrides; null clears one, so the class rule (or hand-set value) applies. */
export type RoomOverrides = { complexity: Complexity | null; restricted: boolean | null };

export interface AdminStore {
  /** Whether this signed-in user is on the admins list (#72). */
  isAdmin(userId: string): Promise<boolean>;
  /**
   * Sets a room's capacity override (#49 Decisions: "Admin only (Recommended)"), or clears it
   * with null. False when no room has this code.
   */
  setRoomCapacity(code: string, capacity: number | null): Promise<boolean>;
  /** The approval queue, most users first. Aggregates only, never who used a type (data model 4.4). */
  eventTypeQueue(): Promise<QueuedEventType[]>;
  /**
   * Records an admin's decision on a queued type, matched case-insensitively. False when the
   * type is not in the queue (unknown, used by fewer than 2 users, seeded or already decided).
   */
  decideEventType(eventType: string, decision: EventTypeDecision): Promise<boolean>;
  /** One rule per class ASIO lists (#74 Decisions: "Any class ASIO lists (Recommended)"). */
  classRules(): Promise<Record<string, ClassRule>>;
  /**
   * Saves a class's rule; its rooms follow at once, since rooms are read through `effectiveRoom`
   * (#74 Decisions: "Immediately"). That holds once #69's read-time view exists; until then a
   * changed rule reaches the rooms at the next sync. False when ASIO lists no such class.
   */
  saveClassRule(asioClass: string, rule: ClassRule): Promise<boolean>;
  /** Sets or clears a room's overrides. False when no room has this code. */
  setRoomOverrides(code: string, overrides: RoomOverrides): Promise<boolean>;
  /** Every room with its effective values, by code. */
  rooms(): Promise<AdminRoom[]>;
  /** The admin's start of the next-semester warning (#82), or null: not set, the fallback rule applies. */
  semesterSafeUntil(): Promise<UtcInstant | null>;
  /** Sets it (the UTC instant of a Tallinn midnight), or clears it with null. */
  setSemesterSafeUntil(at: UtcInstant | null): Promise<void>;
}

/** The same key the popularity function uses (#87): case-insensitive, trimmed. */
export function eventTypeKey(eventType: string): string {
  return eventType.trim().toLowerCase();
}

/** The data an in-memory store starts from. */
/** A stored room for an in-memory store; omitted fields take neutral values. */
export type AdminRoomSeed = { code: string; capacity?: number | null } & Partial<StoredRoom>;

export type AdminSeed = {
  admins?: string[];
  rooms?: (string | AdminRoomSeed)[];
  /** The class rules, one per class ASIO lists. */
  classRules?: Record<string, ClassRule>;
  /** Types seeded in `rooms.event_types`: shared without approval. */
  seeded?: string[];
  /** Searches' event types and their owners. */
  uses?: { eventType: string; owner: string }[];
  /** The stored warning date (#82). */
  semesterSafeUntil?: UtcInstant | null;
};

/** An in-memory AdminStore for tests; also the reference for the contract. */
export function createMemoryAdminStore(seed: AdminSeed = {}) {
  const admins = new Set(seed.admins ?? []);
  type Stored = StoredRoom & { code: string; asioCapacity: number | null; capacityOverride: number | null };
  const rooms = new Map<string, Stored>(
    (seed.rooms ?? []).map((r) => {
      const { code, capacity = null, ...rest } = typeof r === "string" ? { code: r } : r;
      return [code, { asioClass: null, ownRestricted: false, active: true, handComplexity: "other", complexityOverride: null, restrictedOverride: null, ...rest, code, asioCapacity: capacity, capacityOverride: null }];
    }),
  );
  const rules = new Map<string, ClassRule>(Object.entries(seed.classRules ?? {}));
  const seeded = new Set((seed.seeded ?? []).map(eventTypeKey));
  const decisions = new Map<string, EventTypeDecision>();
  let safeUntil = seed.semesterSafeUntil ?? null;

  const queue = (): QueuedEventType[] => {
    const byKey = new Map<string, { owners: Set<string>; spellings: Map<string, number> }>();
    for (const { eventType, owner } of seed.uses ?? []) {
      const key = eventTypeKey(eventType);
      const entry = byKey.get(key) ?? { owners: new Set(), spellings: new Map() };
      entry.owners.add(owner);
      entry.spellings.set(eventType.trim(), (entry.spellings.get(eventType.trim()) ?? 0) + 1);
      byKey.set(key, entry);
    }
    return [...byKey]
      .filter(([key, { owners }]) => owners.size >= 2 && !seeded.has(key) && !decisions.has(key))
      .map(([, { owners, spellings }]) => ({
        eventType: [...spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
        users: owners.size,
      }))
      .sort((a, b) => b.users - a.users || a.eventType.localeCompare(b.eventType));
  };

  const store: AdminStore = {
    async isAdmin(userId) {
      return admins.has(userId);
    },
    async setRoomCapacity(code, value) {
      const room = rooms.get(code);
      if (!room) return false;
      room.capacityOverride = value;
      return true;
    },
    async eventTypeQueue() {
      return queue();
    },
    async decideEventType(eventType, decision) {
      const key = eventTypeKey(eventType);
      if (!queue().some((q) => eventTypeKey(q.eventType) === key)) return false;
      decisions.set(key, decision);
      return true;
    },
    async classRules() {
      return Object.fromEntries([...rules].map(([name, rule]) => [name, { ...rule }]));
    },
    async saveClassRule(asioClass, rule) {
      if (!rules.has(asioClass)) return false;
      rules.set(asioClass, { ...rule });
      return true;
    },
    async setRoomOverrides(code, overrides) {
      const room = rooms.get(code);
      if (!room) return false;
      room.complexityOverride = overrides.complexity;
      room.restrictedOverride = overrides.restricted;
      return true;
    },
    async rooms() {
      const current = Object.fromEntries(rules);
      return [...rooms.values()]
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((room) => ({
          code: room.code,
          asioClass: room.asioClass,
          capacity: room.capacityOverride ?? room.asioCapacity,
          capacityOverride: room.capacityOverride,
          complexityOverride: room.complexityOverride,
          ownRestricted: room.ownRestricted,
          restrictedOverride: room.restrictedOverride,
          ...effectiveRoom(room, current),
        }));
    },
    async semesterSafeUntil() {
      return safeUntil;
    },
    async setSemesterSafeUntil(at) {
      safeUntil = at;
    },
  };
  return {
    ...store,
    /** For tests: what the store holds. */
    capacityOf: (code: string) => rooms.get(code)?.capacityOverride,
    decisionOf: (eventType: string) => decisions.get(eventTypeKey(eventType)),
  };
}
