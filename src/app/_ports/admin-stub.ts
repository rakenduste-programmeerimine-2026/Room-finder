import { ROOM_CAPACITY } from "@/app/_lib/admin";
import { COMPLEXITIES, type Complexity } from "./ports";
import type { Admin, AdminRoom, ClassRule, QueuedEventType, RoomOverrides } from "./admin";

/** A room as ASIO and the seed give it, before the class rule and the admin's overrides. */
type BaseRoom = { code: string; asioClass: string | null; capacity: number | null; complexity: Complexity; ownRestricted: boolean };

const base = (code: string, asioClass: string, capacity: number | null, complexity: Complexity, ownRestricted = false): BaseRoom => ({
  code,
  asioClass,
  capacity,
  complexity,
  ownRestricted,
});

/** Made-up rooms: some with an unknown capacity, one with ASIO's own "*". */
const ROOMS: BaseRoom[] = [
  base("DEMO-101", "AUD21-25", 30, "google_form"),
  base("DEMO-102", "ARV", 24, "google_form"),
  base("DEMO-103", "NOU", 8, "contact_owner"),
  base("DEMO-301", "AUDyle100", 200, "university_permission"),
  base("DEMO-302", "SPE", null, "contact_owner"),
  base("DEMO-303", "SPE", null, "contact_owner", true),
  base("DEMO-401", "ÜLD", null, "other"),
];

const rule = (complexity: Complexity | null, restricted: boolean, synced = true): ClassRule => ({ complexity, restricted, synced });

/** The classes ASIO listed on 2026-12-01 (`docs/asio/room-classes.md`), with made-up rules. */
const RULES: Record<string, ClassRule> = {
  ARV: rule("institute_permission", true),
  ...Object.fromEntries(
    ["AUD10-20", "AUD21-25", "AUD26-30", "AUD31-40", "AUD41-50", "AUD51-70", "AUD71-100", "AUDyle100"].map((c) => [c, rule(null, false)]),
  ),
  NOU: rule("contact_owner", true),
  RAK: rule("contact_owner", true),
  SPE: rule("contact_owner", true),
  VÄLIS: rule(null, true, false),
  ÜLD: rule("contact_owner", true),
};

const QUEUE: QueuedEventType[] = [
  { eventType: "õpituba", users: 3 },
  { eventType: "häkaton", users: 2 },
];

const fail = (message: string): never => {
  throw new Error(message);
};

/** PLACEHOLDER(#72, #74): the panel on made-up data, used without Supabase settings. Each call starts afresh. */
export function createStubAdmin(): Admin {
  const rules = structuredClone(RULES);
  const capacities = new Map<string, number>();
  const overrides = new Map<string, RoomOverrides>();
  let queue = structuredClone(QUEUE);
  let warnFrom: string | null = null;

  const room = (code: string) => ROOMS.find((r) => r.code === code) ?? fail(`Ruumi ${code} ei leitud.`);
  const effective = (r: BaseRoom): AdminRoom => {
    const own = overrides.get(r.code) ?? { complexity: null, restricted: null };
    const classRule = r.asioClass === null ? undefined : rules[r.asioClass];
    const capacityOverride = capacities.get(r.code) ?? null;
    return {
      code: r.code,
      asioClass: r.asioClass,
      capacity: capacityOverride ?? r.capacity,
      capacityOverride,
      complexity: own.complexity ?? classRule?.complexity ?? r.complexity,
      complexityOverride: own.complexity,
      restricted: r.ownRestricted || (own.restricted ?? classRule?.restricted ?? false),
      ownRestricted: r.ownRestricted,
      restrictedOverride: own.restricted,
      active: classRule?.synced ?? true,
    };
  };
  const complexity = (value: Complexity | null) =>
    value === null || COMPLEXITIES.includes(value) ? value : fail("Tundmatu broneerimise viis.");

  return {
    access: async () => ({ open: true }),
    rooms: async () => ROOMS.map(effective),
    async setRoomCapacity(code, capacity) {
      room(code);
      if (capacity === null) return void capacities.delete(code);
      if (!Number.isInteger(capacity) || capacity < ROOM_CAPACITY.min || capacity > ROOM_CAPACITY.max) {
        fail("Mahutavus peab olema täisarv 1–10 000.");
      }
      capacities.set(code, capacity);
    },
    async setRoomOverrides(code, { complexity: c, restricted }) {
      room(code);
      overrides.set(code, { complexity: complexity(c), restricted });
    },
    classRules: async () => structuredClone(rules),
    async saveClassRule(asioClass, { complexity: c, restricted, synced }) {
      if (!(asioClass in rules)) fail(`ASIO ei loetle klassi ${asioClass}.`);
      rules[asioClass] = { complexity: complexity(c), restricted, synced };
    },
    eventTypeQueue: async () => structuredClone(queue),
    async decideEventType(eventType, decision) {
      if (decision !== "approved" && decision !== "rejected") fail("Tundmatu otsus.");
      const key = eventType.trim().toLocaleLowerCase("et");
      const left = queue.filter((q) => q.eventType.toLocaleLowerCase("et") !== key);
      if (left.length === queue.length) fail(`Tüüp „${eventType}“ ei oota otsust.`);
      queue = left;
    },
    warnFrom: async () => warnFrom,
    async setWarnFrom(at) {
      if (at !== null && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at)) fail("Vigane kuupäev.");
      warnFrom = at;
    },
  };
}
