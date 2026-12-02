/**
 * The real `Rooms` and `EventTypes` adapters (#40): the room catalogue and the
 * event types by popularity, read with the browser client. Written by the
 * backend role with the user's permission (#40 Decisions: "Yes, write and plug in").
 *
 * Both need a session (data model 6), so the first read gives the browser its
 * anonymous session, kept in a cookie (#40 Decisions: "Cookie session on page load").
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous-session";
import type { Database } from "@/lib/supabase/database.types";
import type { EventTypes, Rooms } from "./ports";

type Client = SupabaseClient<Database>;

/** `client` is called when first needed, so no browser client is made during server rendering. */
export function createRoomsAdapter(client: () => Client): Rooms {
  return {
    async list() {
      const supabase = client();
      await ensureAnonymousSession(supabase);
      const { data, error } = await supabase
        .from("rooms")
        .select("code, capacity, bookable_for_teaching, aliases, complexity, event_types, restricted, active");
      if (error) throw new Error(`Ruumide lugemine ebaõnnestus: ${error.message}`);
      return data.map((room) => ({
        code: room.code,
        capacity: room.capacity,
        bookableForTeaching: room.bookable_for_teaching,
        aliases: room.aliases,
        complexity: room.complexity,
        eventTypes: room.event_types,
        restricted: room.restricted,
        active: room.active,
        asioClass: null, // PLACEHOLDER(#69): the class is not stored yet.
        note: null, // PLACEHOLDER(#100): nor the note.
      }));
    },
  };
}

export function createEventTypesAdapter(client: () => Client): EventTypes {
  return {
    async popular() {
      const supabase = client();
      await ensureAnonymousSession(supabase);
      const { data, error } = await supabase.rpc("event_type_popularity");
      if (error) throw new Error(`Ürituse tüüpide lugemine ebaõnnestus: ${error.message}`);
      // The function already orders them by use (data model 4.4).
      return data.map((row) => ({ eventType: row.event_type, useCount: row.use_count }));
    },
  };
}
