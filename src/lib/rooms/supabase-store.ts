/**
 * The room catalogue store on Supabase (#54), on #53's columns and functions
 * (`apply_room_sync`, `get_room_sync_state`, `claim_room_sync_attempt`) and
 * #57's server-only client. Server code only: every call needs the secret key.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { DEFAULT_CLASS_RULES } from "./classes";
import { toUtcInstant, type RoomCatalogueStore } from "./sync";

type Client = SupabaseClient<Database>;

const instant = (value: string | null) => (value === null ? null : toUtcInstant(value));

export function createSupabaseRoomStore(client: Client): RoomCatalogueStore {
  return {
    async classRules() {
      // PLACEHOLDER(#69): the defaults until `room_class_rules` exists; then read it here.
      return { ...DEFAULT_CLASS_RULES };
    },
    async syncedRooms() {
      const { data, error } = await client.from("rooms").select("code, asio_id, capacity, restricted, active");
      if (error) throw new Error(`Could not read the rooms: ${error.message}`);
      return data.map((room) => ({
        code: room.code,
        asioId: room.asio_id,
        capacity: room.capacity,
        restricted: room.restricted,
        active: room.active,
        // PLACEHOLDER(#69): `rooms.asio_class` does not exist yet, so every room's class reads as
        // unknown, and `apply_room_sync()` does not store the class or the complexity yet.
        asioClass: null,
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
