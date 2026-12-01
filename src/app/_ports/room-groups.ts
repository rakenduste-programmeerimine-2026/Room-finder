/**
 * The real `RoomGroups` adapter (#19): the user's room groups in `saved_groups`
 * (kind `room`, data model 4.2 and 5.1), read and written with the browser
 * client under owner-only row level security. Written by the backend role with
 * the user's permission (#40 Decisions: "Yes, write and plug in").
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous-session";
import type { Database } from "@/lib/supabase/database.types";
import type { RoomGroup, RoomGroupSave, RoomGroups } from "./ports";

type Client = SupabaseClient<Database>;
type Row = { id: string; name: string; items: unknown };

const toGroup = (row: Row): RoomGroup => ({
  id: row.id,
  name: row.name,
  roomCodes: (row.items as { room_code: string }[]).map((item) => item.room_code),
});

/** The database's "one name per user and kind" (data model 4.2) as the port's answer. */
const nameTaken = (error: { code?: string; message?: string } | null) =>
  error?.code === "23505" && (error.message ?? "").includes("saved_groups_name_unique");

/** `client` is called when first needed, so no browser client is made during server rendering. */
export function createRoomGroupsAdapter(client: () => Client): RoomGroups {
  return {
    async list() {
      // Without a session the browser has saved nothing yet, so there is nothing to read (the session itself
      // comes with the first catalogue read, #40: "Cookie session on page load").
      const supabase = client();
      if (!(await supabase.auth.getClaims()).data?.claims?.sub) return [];
      const { data, error } = await supabase.from("saved_groups").select("id, name, items").eq("kind", "room");
      if (error) throw new Error(`Ruumigruppide lugemine ebaõnnestus: ${error.message}`);
      return data.map(toGroup);
    },

    async create(name: string, roomCodes: string[]): Promise<RoomGroupSave> {
      const supabase = client();
      await ensureAnonymousSession(supabase);
      const { data, error } = await supabase
        .from("saved_groups")
        .insert({ kind: "room", name, items: roomCodes.map((room_code) => ({ room_code })) })
        .select("id, name, items")
        .single();
      if (nameTaken(error)) return { ok: false, reason: "name_taken" };
      if (error) throw new Error(`Ruumigrupi salvestamine ebaõnnestus: ${error.message}`);
      return { ok: true, group: toGroup(data) };
    },

    async update(id: string, name: string, roomCodes: string[]): Promise<RoomGroupSave> {
      const supabase = client();
      const { data, error } = await supabase
        .from("saved_groups")
        .update({ name, items: roomCodes.map((room_code) => ({ room_code })) })
        .eq("id", id)
        .eq("kind", "room")
        .select("id, name, items");
      if (nameTaken(error)) return { ok: false, reason: "name_taken" };
      if (error) throw new Error(`Ruumigrupi salvestamine ebaõnnestus: ${error.message}`);
      // Row level security hides other users' groups, so "none" means not this user's or gone.
      if (data.length !== 1) throw new Error(`Unknown group ${id}`);
      return { ok: true, group: toGroup(data[0]) };
    },
  };
}
