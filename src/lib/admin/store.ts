/**
 * What the admin Server Actions (#74) need from storage: the port. The Supabase
 * adapter needs #72 (admins, `is_admin()`), #69 (`rooms.capacity_override`) and
 * #87 (event type reviews); until then `createMemoryAdminStore` stands in for
 * tests, and `adminStoreContract` is what the real adapter must pass.
 */

/** An event type waiting for an admin (#87): used by at least 2 users, not seeded, not decided. */
export type QueuedEventType = {
  /** The spelling users typed most often; which one wins a tie is up to the adapter. */
  eventType: string;
  /** How many different users used it. */
  users: number;
};

export type EventTypeDecision = "approved" | "rejected";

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
}

/** The same key the popularity function uses (#87): case-insensitive, trimmed. */
export function eventTypeKey(eventType: string): string {
  return eventType.trim().toLowerCase();
}

/** The data an in-memory store starts from. */
export type AdminSeed = {
  admins?: string[];
  rooms?: string[];
  /** Types seeded in `rooms.event_types`: shared without approval. */
  seeded?: string[];
  /** Searches' event types and their owners. */
  uses?: { eventType: string; owner: string }[];
};

/** An in-memory AdminStore for tests; also the reference for the contract. */
export function createMemoryAdminStore(seed: AdminSeed = {}) {
  const admins = new Set(seed.admins ?? []);
  const capacity = new Map<string, number | null>((seed.rooms ?? []).map((code) => [code, null]));
  const seeded = new Set((seed.seeded ?? []).map(eventTypeKey));
  const decisions = new Map<string, EventTypeDecision>();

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
      if (!capacity.has(code)) return false;
      capacity.set(code, value);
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
  };
  return {
    ...store,
    /** For tests: what the store holds. */
    capacityOf: (code: string) => capacity.get(code),
    decisionOf: (eventType: string) => decisions.get(eventTypeKey(eventType)),
  };
}
