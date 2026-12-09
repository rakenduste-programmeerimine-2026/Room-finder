/**
 * The real `Rooms` and `EventTypes` adapters (#40): the room catalogue and the
 * event types by popularity, read with the browser client. Written by the
 * backend role with the user's permission (#40 Decisions: "Yes, write and plug in").
 *
 * Both need a session (data model 6), so the first read gives the browser its
 * anonymous session, kept in a cookie (#40 Decisions: "Cookie session on page load").
 *
 * Rooms are read from `rooms_effective` (#69): the admins' capacity, class rules and
 * overrides apply at once, and places of a class that is not synced (VÄLIS) read as
 * inactive (#74 Decisions, 2026-12-09: "Switch now"; frontend change with the user's
 * permission, 2026-12-09: "do the frontend yourself").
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
        .from("rooms_effective")
        .select("code, capacity, bookable_for_teaching, aliases, complexity, event_types, restricted, active, asio_class");
      if (error) throw new Error(`Ruumide lugemine ebaõnnestus: ${error.message}`);
      // A view's columns are all nullable in the generated types; `rooms` gives none of these as null.
      return data.map((room) => ({
        code: room.code!,
        capacity: room.capacity,
        bookableForTeaching: room.bookable_for_teaching === true,
        aliases: room.aliases ?? [],
        complexity: room.complexity!,
        eventTypes: room.event_types ?? [],
        restricted: room.restricted === true,
        active: room.active === true,
        asioClass: room.asio_class,
        note: null, // PLACEHOLDER(#100): the note is not stored yet.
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
