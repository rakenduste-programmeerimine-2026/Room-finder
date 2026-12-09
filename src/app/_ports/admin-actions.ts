import type { UtcInstant } from "@/app/_lib/time/tallinn";
import type { AdminResult } from "@/lib/admin/server";
import type { Admin } from "./admin";

type ServerActions = typeof import("@/lib/admin/actions");

/** The backend's admin Server Actions (#74) the panel uses. */
export type AdminActions = Pick<
  ServerActions,
  | "listRooms"
  | "setRoomCapacity"
  | "setRoomOverrides"
  | "getRoomClassRules"
  | "saveRoomClassRule"
  | "listEventTypeQueue"
  | "decideEventType"
  | "getSemesterSafeUntil"
  | "setSemesterSafeUntil"
>;

/** Where the next-semester warning date is read and written (#20). */
export type WarnFromSetting = { read(): Promise<UtcInstant | null>; write(at: UtcInstant | null): Promise<void> };

/** Imported only when the panel asks, so the component tests never load the server modules behind it. */
const serverActions = (): Promise<AdminActions> => import("@/lib/admin/actions");

async function answer<T>(result: Promise<AdminResult<T>>): Promise<T> {
  const settled = await result;
  if (!settled.ok) throw new Error(settled.error);
  return settled;
}

/** The warning date through the backend's actions (#74, #82), which check the admin and the date. */
const actionsWarnFrom = (load: () => Promise<AdminActions>): WarnFromSetting => ({
  read: async () => (await answer((await load()).getSemesterSafeUntil())).safeUntil,
  write: async (at) => {
    await answer((await load()).setSemesterSafeUntil(at));
  },
});

/**
 * The real `Admin` adapter (#73): the backend's admin Server Actions (#74), which check the session
 * and the admins list themselves. The panel opens when the room list answers; otherwise it shows
 * the backend's reason, such as "Selleks on vaja administraatori õigusi."
 */
export function createAdminAdapter(load: () => Promise<AdminActions> = serverActions, warnFrom: WarnFromSetting = actionsWarnFrom(load)): Admin {
  return {
    async access() {
      const result = await (await load()).listRooms();
      return result.ok ? { open: true } : { open: false, reason: result.error };
    },
    rooms: async () => (await answer((await load()).listRooms())).rooms,
    async setRoomCapacity(code, capacity) {
      await answer((await load()).setRoomCapacity(code, capacity));
    },
    async setRoomOverrides(code, overrides) {
      await answer((await load()).setRoomOverrides(code, overrides));
    },
    classRules: async () => (await answer((await load()).getRoomClassRules())).rules,
    async saveClassRule(asioClass, rule) {
      await answer((await load()).saveRoomClassRule(asioClass, rule));
    },
    eventTypeQueue: async () => (await answer((await load()).listEventTypeQueue())).queue,
    async decideEventType(eventType, decision) {
      await answer((await load()).decideEventType(eventType, decision));
    },
    warnFrom: () => warnFrom.read(),
    setWarnFrom: (at) => warnFrom.write(at),
  };
}
