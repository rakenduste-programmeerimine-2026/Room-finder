/**
 * The room catalogue store on Supabase (#54), on #53's columns and functions
 * (`apply_room_sync`, `get_room_sync_state`, `claim_room_sync_attempt`), #69's
 * `room_class_rules` and `rooms.asio_class`, and #57's server-only client.
 * Server code only: every call needs the secret key.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Complexity } from "@/lib/matching/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { ClassRule } from "./classes";
import { toUtcInstant, type RoomCatalogueStore } from "./sync";

type Client = SupabaseClient<Database>;

const instant = (value: string | null) => (value === null ? null : toUtcInstant(value));

export function createSupabaseRoomStore(client: Client): RoomCatalogueStore {
  return {
    async classRules() {
      // The admins' rules (#74), one read per sync; the migration seeds #68's defaults.
      const { data, error } = await client.from("room_class_rules").select("asio_class, complexity, restricted, synced");
      if (error) throw new Error(`Could not read the room class rules: ${error.message}`);
      return Object.fromEntries(
        data.map((row): [string, ClassRule] => [row.asio_class, { complexity: row.complexity as Complexity | null, restricted: row.restricted, synced: row.synced }]),
      );
    },
    async syncedRooms() {
      const { data, error } = await client.from("rooms").select("code, asio_id, capacity, restricted, active, asio_class");
      if (error) throw new Error(`Could not read the rooms: ${error.message}`);
      return data.map((room) => ({
        code: room.code,
        asioId: room.asio_id,
        capacity: room.capacity,
        restricted: room.restricted,
        active: room.active,
        asioClass: room.asio_class,
      }));
    },

    async apply(plan, syncedAt) {
      // One transaction in the database: releases, then deactivations, then upserts, then the stamp.
      const { error } = await client.rpc("apply_room_sync", { p_plan: plan as unknown as Json, p_synced_at: syncedAt });
      if (error) throw new Error(`Could not apply the room sync: ${error.message}`);
    },

    async state() {
      // A function with OUT parameters answers one object; the generated types only know a record.
      const { data, error } = await client.rpc("get_room_sync_state");
      if (error) throw new Error(`Could not read the room sync state: ${error.message}`);
      const row = data as { last_synced_at: string | null; last_attempt_at: string | null };
      return { lastSyncedAt: instant(row.last_synced_at), lastAttemptAt: instant(row.last_attempt_at) };
    },

    async claimAttempt(now, minGapMs) {
      const { data, error } = await client.rpc("claim_room_sync_attempt", { p_now: now, p_min_gap_ms: minGapMs });
      if (error) throw new Error(`Could not claim a room sync attempt: ${error.message}`);
      return data;
    },
  };
}
