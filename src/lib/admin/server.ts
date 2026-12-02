/**
 * The admin actions' logic (#74), apart from Next.js: who may act, what is valid, and the
 * user's message in Estonian (details only in the log). `actions.ts` wires it to Next.js.
 */
import type { AdminStore, EventTypeDecision, QueuedEventType } from "./store";

/** The limits the database checks (rooms: code 1–32 characters; searches: event type 1–60). */
export const ADMIN_LIMITS = { maxCodeLength: 32, minCapacity: 1, maxCapacity: 10_000, maxEventTypeLength: 60 };

export class NotConfiguredError extends Error {}

export type AdminResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export type AdminDeps = {
  userId: () => Promise<string | null>;
  /** Throws NotConfiguredError until #72, #69 and #87 exist. */
  store: () => AdminStore;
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
};

/** Runs `act` for a signed-in admin only; every failure becomes an Estonian message. */
async function asAdmin<T>(deps: AdminDeps, label: string, act: (store: AdminStore) => Promise<AdminResult<T>>): Promise<AdminResult<T>> {
  const userId = await deps.userId();
  if (userId === null) return { ok: false, error: MESSAGES.noSession };
  let store: AdminStore;
  try {
    store = deps.store();
  } catch (error) {
    if (error instanceof NotConfiguredError) return { ok: false, error: MESSAGES.notConfigured };
    console.error(`Admin action ${label} could not reach its store`, error);
    return { ok: false, error: MESSAGES.failed };
  }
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
    const room = typeof code === "string" ? code.trim() : "";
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
