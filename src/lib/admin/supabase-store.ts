/**
 * The AdminStore on Supabase (#74): the admin's own session, never the secret key, so the
 * database decides with `is_admin()` (#72) and row level security on every read and write.
 * Built on #69 (`room_class_rules`, `rooms_effective`, `set_room_overrides`, `set_room_capacity`),
 * #82 (`get_`/`set_semester_safe_until`) and #87 (`event_type_review_queue`, `decide_event_type`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Complexity } from "@/lib/matching/types";
import { toUtcInstant } from "@/lib/rooms/sync";
import type { Database } from "@/lib/supabase/database.types";
import type { AdminStore } from "./store";

type Client = SupabaseClient<Database>;

/** Throws with the database's message; the action logs it and answers in Estonian. */
function check<T>(label: string, { data, error }: { data: T | null; error: { message: string } | null }): T | null {
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

/** As `check`, for reads that answer rows: none is an empty list. */
const rowsOf = <T,>(label: string, answer: { data: T[] | null; error: { message: string } | null }): T[] => check(label, answer) ?? [];

export function createSupabaseAdminStore(client: Client): AdminStore {
  return {
    // The JWT decides, not the id: `is_admin()` reads app_metadata.role of the caller's session.
    async isAdmin() {
      return check("is_admin", await client.rpc("is_admin")) === true;
    },

    async setRoomCapacity(code, capacity) {
      // The generated types do not know that p_capacity may be null; the function clears it then.
      return check("set_room_capacity", await client.rpc("set_room_capacity", { p_code: code, p_capacity: capacity as number })) === true;
    },

    async eventTypeQueue() {
      const rows = rowsOf("event_type_review_queue", await client.rpc("event_type_review_queue"));
      return rows.map((row) => ({ eventType: row.event_type, users: Number(row.user_count) }));
    },

    async decideEventType(eventType, decision) {
      return check("decide_event_type", await client.rpc("decide_event_type", { p_event_type: eventType, p_decision: decision })) === true;
    },

    async classRules() {
      const rows = rowsOf("room_class_rules", await client.from("room_class_rules").select("asio_class, complexity, restricted, synced"));
      return Object.fromEntries(
        rows.map((row) => [row.asio_class, { complexity: row.complexity as Complexity | null, restricted: row.restricted, synced: row.synced }]),
      );
    },

    async saveClassRule(asioClass, rule) {
      // Only existing rows are updated ("Any class ASIO lists"); none back means no such class.
      const rows = rowsOf(
        "room_class_rules update",
        await client
          .from("room_class_rules")
          .update({ complexity: rule.complexity, restricted: rule.restricted, synced: rule.synced })
          .eq("asio_class", asioClass)
          .select("asio_class"),
      );
      return rows.length > 0;
    },

    async setRoomOverrides(code, overrides) {
      return check(
        "set_room_overrides",
        await client.rpc("set_room_overrides", {
          p_code: code,
          // As above: null clears the override.
          p_complexity: overrides.complexity as Complexity,
          p_restricted: overrides.restricted as boolean,
        }),
      ) === true;
    },

    async rooms() {
      const rows = rowsOf(
        "rooms_effective",
        await client
          .from("rooms_effective")
          .select("code, asio_class, capacity, capacity_override, complexity, complexity_override, restricted, own_restricted, restricted_override, active")
          .order("code"),
      );
      // A view's columns are all nullable in the generated types; the view never gives null for these.
      return rows.map((row) => ({
        code: row.code!,
        asioClass: row.asio_class,
        capacity: row.capacity,
        capacityOverride: row.capacity_override,
        complexity: row.complexity as Complexity,
        complexityOverride: row.complexity_override as Complexity | null,
        restricted: row.restricted === true,
        ownRestricted: row.own_restricted === true,
        restrictedOverride: row.restricted_override,
        active: row.active === true,
      }));
    },

    async semesterSafeUntil() {
      const at = check("get_semester_safe_until", await client.rpc("get_semester_safe_until"));
      return at ? toUtcInstant(at) : null;
    },

    async setSemesterSafeUntil(at) {
      check("set_semester_safe_until", await client.rpc("set_semester_safe_until", { p_safe_until: at as string }));
    },
  };
}
