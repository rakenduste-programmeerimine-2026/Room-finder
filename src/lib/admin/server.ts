/**
 * The admin actions' logic (#74), apart from Next.js: who may act, what is valid, and the
 * user's message in Estonian (details only in the log). `actions.ts` wires it to Next.js.
 */
import { COMPLEXITIES, type Complexity, type UtcInstant } from "@/lib/matching/types";
import type { ClassRule } from "@/lib/rooms/classes";
import { isValidSafeUntil } from "@/lib/semester/warn-from";
import type { AdminRoom, AdminStore, EventTypeDecision, QueuedEventType, RoomOverrides } from "./store";

/** The limits the database checks (rooms: code 1–32 characters; searches: event type 1–60). */
export const ADMIN_LIMITS = { maxCodeLength: 32, minCapacity: 1, maxCapacity: 10_000, maxEventTypeLength: 60, maxClassLength: 32 };

export class NotConfiguredError extends Error {}

export type AdminResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export type AdminDeps = {
  userId: () => Promise<string | null>;
  /** Throws NotConfiguredError when the server has no Supabase settings. */
  store: () => AdminStore;
  /** The current time; the warning date must be a later day (#102). */
  now?: () => UtcInstant;
};

const MESSAGES = {
  noSession: "Seanss puudub. Logi uuesti sisse.",
  notAdmin: "Selleks on vaja administraatori õigusi.",
  notConfigured: "Administraatori tööriistad ei ole veel seadistatud.",
  failed: "Muudatust ei saanud salvestada. Proovi uuesti.",
  noRoom: "Sellise koodiga ruumi ei ole.",
  badCapacity: `Mahutavus peab olema täisarv ${ADMIN_LIMITS.minCapacity}–${ADMIN_LIMITS.maxCapacity} või tühi.`,
  badType: `Ürituse tüüp peab olema 1–${ADMIN_LIMITS.maxEventTypeLength} märki.`,
  badDecision: "Otsus peab olema kinnitamine või tagasilükkamine.",
  notQueued: "Seda tüüpi ei ole kinnitamist ootavate seas. Värskenda nimekirja.",
  noClass: "Sellist ruumiklassi ASIO ei loetle.",
  badRule: "Reeglis peab olema keerukusklass või tühi, piiratud jah/ei ja sünkroonitav jah/ei.",
  badOverrides: "Erisustes peab olema keerukusklass või tühi ning piiratud jah, ei või tühi.",
  badSafeUntil: "Hoiatuse kuupäev peab olema tulevikus (Tallinna kesköö) või tühi.",
};

const isComplexityOrNull = (value: unknown): value is Complexity | null =>
  value === null || (typeof value === "string" && (COMPLEXITIES as readonly string[]).includes(value));
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const roomCode = (code: unknown) => (typeof code === "string" ? code.trim() : "");

/** Runs `act` for a signed-in admin only; every failure becomes an Estonian message. */
async function asAdmin<T>(deps: AdminDeps, label: string, act: (store: AdminStore) => Promise<AdminResult<T>>): Promise<AdminResult<T>> {
  // The store first: without Supabase settings there is no session to check either.
  let store: AdminStore;
  try {
    store = deps.store();
  } catch (error) {
    if (error instanceof NotConfiguredError) return { ok: false, error: MESSAGES.notConfigured };
    console.error(`Admin action ${label} could not reach its store`, error);
    return { ok: false, error: MESSAGES.failed };
  }
  const userId = await deps.userId();
  if (userId === null) return { ok: false, error: MESSAGES.noSession };
  try {
    if (!(await store.isAdmin(userId))) return { ok: false, error: MESSAGES.notAdmin };
    return await act(store);
  } catch (error) {
    console.error(`Admin action ${label} failed`, error);
    return { ok: false, error: MESSAGES.failed };
  }
}

/** Sets a room's capacity, or clears it with null (#49 Decisions: "Admin only (Recommended)"). */
export function handleSetRoomCapacity(deps: AdminDeps, code: unknown, capacity: unknown): Promise<AdminResult> {
  return asAdmin(deps, "setRoomCapacity", async (store) => {
    const room = roomCode(code);
    if (room.length < 1 || room.length > ADMIN_LIMITS.maxCodeLength) return { ok: false, error: MESSAGES.noRoom };
    if (
      capacity !== null &&
      !(Number.isInteger(capacity) && (capacity as number) >= ADMIN_LIMITS.minCapacity && (capacity as number) <= ADMIN_LIMITS.maxCapacity)
    ) {
      return { ok: false, error: MESSAGES.badCapacity };
    }
    if (!(await store.setRoomCapacity(room, capacity as number | null))) return { ok: false, error: MESSAGES.noRoom };
    return { ok: true };
  });
}

/** The event types waiting for approval (#87: "Both: 2 users, then admin (Recommended)"). */
export function handleEventTypeQueue(deps: AdminDeps): Promise<AdminResult<{ queue: QueuedEventType[] }>> {
  return asAdmin(deps, "eventTypeQueue", async (store) => ({ ok: true, queue: await store.eventTypeQueue() }));
}

/** Approves or rejects a queued event type; an approved one reaches everyone's suggestions (#87). */
export function handleDecideEventType(deps: AdminDeps, eventType: unknown, decision: unknown): Promise<AdminResult> {
  return asAdmin(deps, "decideEventType", async (store) => {
    const type = typeof eventType === "string" ? eventType.trim() : "";
    if (type.length < 1 || type.length > ADMIN_LIMITS.maxEventTypeLength) return { ok: false, error: MESSAGES.badType };
    if (decision !== "approved" && decision !== "rejected") return { ok: false, error: MESSAGES.badDecision };
    if (!(await store.decideEventType(type, decision as EventTypeDecision))) return { ok: false, error: MESSAGES.notQueued };
    return { ok: true };
  });
}

/** Every room with its effective values and overrides, for the admin panel (#73). */
export function handleListRooms(deps: AdminDeps): Promise<AdminResult<{ rooms: AdminRoom[] }>> {
  return asAdmin(deps, "listRooms", async (store) => ({ ok: true, rooms: await store.rooms() }));
}

/** One rule per class ASIO lists (#74 Decisions: "Any class ASIO lists (Recommended)"). */
export function handleClassRules(deps: AdminDeps): Promise<AdminResult<{ rules: Record<string, ClassRule> }>> {
  return asAdmin(deps, "classRules", async (store) => ({ ok: true, rules: await store.classRules() }));
}

/**
 * Saves a class's rule; its rooms follow at once (#74 Decisions: "Immediately") once #69's
 * read-time view exists, and at the next sync until then. Syncing can be turned on or off for any
 * class, VÄLIS included ("Editable for all").
 */
export function handleSaveClassRule(deps: AdminDeps, asioClass: unknown, rule: unknown): Promise<AdminResult> {
  return asAdmin(deps, "saveClassRule", async (store) => {
    const name = typeof asioClass === "string" ? asioClass.trim() : "";
    if (name.length < 1 || name.length > ADMIN_LIMITS.maxClassLength) return { ok: false, error: MESSAGES.noClass };
    if (!isRecord(rule) || !isComplexityOrNull(rule.complexity) || typeof rule.restricted !== "boolean" || typeof rule.synced !== "boolean") {
      return { ok: false, error: MESSAGES.badRule };
    }
    const clean: ClassRule = { complexity: rule.complexity, restricted: rule.restricted, synced: rule.synced };
    if (!(await store.saveClassRule(name, clean))) return { ok: false, error: MESSAGES.noClass };
    return { ok: true };
  });
}

/**
 * Sets or clears a room's overrides (null clears one). They beat the class rule, but never lift
 * ASIO's own "*" (#74 Decisions: "Override, but ASIO's * stays").
 */
export function handleSetRoomOverrides(deps: AdminDeps, code: unknown, overrides: unknown): Promise<AdminResult> {
  return asAdmin(deps, "setRoomOverrides", async (store) => {
    const room = roomCode(code);
    if (room.length < 1 || room.length > ADMIN_LIMITS.maxCodeLength) return { ok: false, error: MESSAGES.noRoom };
    if (!isRecord(overrides) || !isComplexityOrNull(overrides.complexity) || !(overrides.restricted === null || typeof overrides.restricted === "boolean")) {
      return { ok: false, error: MESSAGES.badOverrides };
    }
    const clean: RoomOverrides = { complexity: overrides.complexity, restricted: overrides.restricted as boolean | null };
    if (!(await store.setRoomOverrides(room, clean))) return { ok: false, error: MESSAGES.noRoom };
    return { ok: true };
  });
}

/** The admin's start of the next-semester warning (#82), or null: the fallback rule applies (#20). */
export function handleGetSemesterSafeUntil(deps: AdminDeps): Promise<AdminResult<{ safeUntil: UtcInstant | null }>> {
  return asAdmin(deps, "getSemesterSafeUntil", async (store) => ({ ok: true, safeUntil: await store.semesterSafeUntil() }));
}

/**
 * Sets the warning date: the UTC instant of the Tallinn midnight of the first warned day, a day
 * after today (#102); null clears it (#74 "Added 2026-12-01").
 */
export function handleSetSemesterSafeUntil(deps: AdminDeps, at: unknown): Promise<AdminResult> {
  return asAdmin(deps, "setSemesterSafeUntil", async (store) => {
    const now = (deps.now ?? (() => new Date().toISOString().slice(0, 19) + "Z"))();
    if (!isValidSafeUntil(at, now)) return { ok: false, error: MESSAGES.badSafeUntil };
    await store.setSemesterSafeUntil(at);
    return { ok: true };
  });
}
