/**
 * Keeps `rooms` in step with ASIO's room list (#54): lazily, when the list is
 * read and due, and on a user's refresh at most once per 24 hours. No
 * scheduler (#54 Decisions: "Lazy, no scheduler").
 */
import type { AsioRoom } from "@/lib/asio/types";
import type { ClassRule } from "./classes";
import { planRoomSync, type RoomSyncPlan, type SyncedRoom } from "./plan";

type UtcInstant = string;

/** Where the synced rooms and the sync's own state live (#53). */
export interface RoomCatalogueStore {
  /** Every row's synced fields, including rooms without an ASIO id. */
  syncedRooms(): Promise<SyncedRoom[]>;
  /** Applies the plan (releases, then deactivations, then upserts) and stamps `lastSyncedAt`, in one transaction. */
  apply(plan: RoomSyncPlan, syncedAt: UtcInstant): Promise<void>;
  state(): Promise<{ lastSyncedAt: UtcInstant | null; lastAttemptAt: UtcInstant | null }>;
  /** Stamps `lastAttemptAt = now` only if the last attempt is at least `minGapMs` old; atomic. */
  claimAttempt(now: UtcInstant, minGapMs: number): Promise<boolean>;
  /** The class rules admins edit (#74), one per class ASIO lists. */
  classRules(): Promise<Record<string, ClassRule>>;
}

/** Any instant (ms, or ISO with milliseconds or "+00:00") as "YYYY-MM-DDTHH:MM:SSZ". */
export const toUtcInstant = (t: number | string): UtcInstant =>
  new Date(typeof t === "number" ? t : Date.parse(t)).toISOString().replace(/\.\d{3}Z$/, "Z");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Constants are open to change (#54). */
export const SYNC_RULES = {
  /** "24 h since last sync (Recommended)" (#54 Decisions), and the least time between two attempts. */
  attemptGapMs: 24 * HOUR,
  /** "once a month" (#54 Requirements). */
  maxAgeMs: 30 * DAY,
};

/**
 * PLACEHOLDER(#20): semester starts, 1 September and 1 February at Tallinn midnight
 * (#54 Unconfirmed decisions), as UTC: summer time (UTC+3) in September, winter (UTC+2) in February.
 */
export function semesterStartsBetween(from: UtcInstant, to: UtcInstant): UtcInstant[] {
  const [a, b] = [Date.parse(from), Date.parse(to)];
  const starts: UtcInstant[] = [];
  for (let year = new Date(a).getUTCFullYear(); year <= new Date(b).getUTCFullYear() + 1; year++) {
    for (const start of [`${year}-01-31T22:00:00Z`, `${year}-08-31T21:00:00Z`]) {
      const t = Date.parse(start);
      if (t > a && t <= b) starts.push(start);
    }
  }
  return starts.sort();
}

/** Due when never synced, 30 days old or older, or a semester start has passed since. */
export function isDue(lastSyncedAt: UtcInstant | null, now: UtcInstant): boolean {
  if (lastSyncedAt === null) return true;
  if (Date.parse(now) - Date.parse(lastSyncedAt) >= SYNC_RULES.maxAgeMs) return true;
  return semesterStartsBetween(lastSyncedAt, now).length > 0;
}

export type SyncDeps = {
  /**
   * ASIO's room list read fresh, past the cache (#54 Unconfirmed decisions). `unsynced`: the
   * classes whose pages it must read, to know which places to leave out (#74 "Editable for all").
   */
  fetchRoomList: (unsynced: string[]) => Promise<AsioRoom[]>;
  store: RoomCatalogueStore;
  now: () => UtcInstant;
};

/** Reads ASIO's list and stores it; returns the stored sync time. */
async function sync({ fetchRoomList, store, now }: SyncDeps): Promise<UtcInstant> {
  const rules = await store.classRules();
  const unsynced = Object.keys(rules).filter((name) => !rules[name].synced);
  const [list, current] = await Promise.all([fetchRoomList(unsynced), store.syncedRooms()]);
  const plan = planRoomSync(current, list, rules);
  const syncedAt = now();
  await store.apply(plan, syncedAt);
  return syncedAt;
}

/** When the room list is read: syncs if due and no attempt was made in the last 24 h. */
export async function syncIfDue(deps: SyncDeps): Promise<"synced" | "not_due" | "tried_recently"> {
  const at = deps.now();
  const { lastSyncedAt } = await deps.store.state();
  if (!isDue(lastSyncedAt, at)) return "not_due";
  if (!(await deps.store.claimAttempt(at, SYNC_RULES.attemptGapMs))) return "tried_recently";
  await sync(deps);
  return "synced";
}

export type SyncState = {
  /** When the list was last synced (UTC), or null if never. */
  lastSyncedAt: UtcInstant | null;
  /** When the next refresh is allowed (UTC), or null if now. */
  nextRefreshAt: UtcInstant | null;
};

export type RefreshAnswer = SyncState & { refreshed: boolean };

/**
 * The next refresh is allowed 24 h after the last attempt, by anyone (#54). Null once that has
 * come: the store's claim includes the gap's end (data model 4.6).
 */
export function nextRefreshAt(lastAttemptAt: UtcInstant | null, now: UtcInstant): UtcInstant | null {
  if (lastAttemptAt === null) return null;
  const next = Date.parse(lastAttemptAt) + SYNC_RULES.attemptGapMs;
  return next > Date.parse(now) ? toUtcInstant(next) : null;
}

/** The sync state as the UI shows it (#94), without starting a sync. */
export async function readSyncState(store: RoomCatalogueStore, now: UtcInstant): Promise<SyncState> {
  const { lastSyncedAt, lastAttemptAt } = await store.state();
  return { lastSyncedAt: lastSyncedAt && toUtcInstant(lastSyncedAt), nextRefreshAt: nextRefreshAt(lastAttemptAt, now) };
}

/** A user's refresh: at most one per 24 h for everyone together. */
export async function refreshRooms(deps: SyncDeps): Promise<RefreshAnswer> {
  const at = deps.now();
  if (!(await deps.store.claimAttempt(at, SYNC_RULES.attemptGapMs))) {
    return { refreshed: false, ...(await readSyncState(deps.store, at)) };
  }
  // The attempt is stamped `at`, so the next refresh is allowed 24 h later (#94); the list is
  // stored when ASIO has answered, which a later read also says.
  const syncedAt = await sync(deps);
  return { refreshed: true, lastSyncedAt: syncedAt, nextRefreshAt: nextRefreshAt(at, at) };
}
