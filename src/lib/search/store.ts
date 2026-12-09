/**
 * Where a search's state is kept (#23 slice 2). The writes need the server
 * key (data model Q11): clients may not update `status`, `result` or `error`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Complexity } from "@/lib/matching/types";
import type { Database } from "@/lib/supabase/database.types";
import type { RoomRow, SearchRow, StoredResult } from "./stored";

export interface SearchStore {
  /** pending → running, only if it is still pending; false otherwise (a second run is refused). */
  claim(id: string): Promise<boolean>;
  /** running → done with its result. */
  finish(id: string, result: StoredResult): Promise<void>;
  /** running → failed with the user's message. */
  fail(id: string, message: string): Promise<void>;
}

type Client = SupabaseClient<Database>;

/** The search store on a Supabase client with the server key. */
export function createSupabaseSearchStore(client: Client): SearchStore {
  const write = async (id: string, values: Database["public"]["Tables"]["searches"]["Update"]) => {
    // Status and result (or error) in one update, as the table's checks require.
    const { error } = await client.from("searches").update(values).eq("id", id).eq("status", "running");
    if (error) throw new Error(`Could not save search ${id}: ${error.message}`);
  };
  return {
    async claim(id) {
      const { data, error } = await client
        .from("searches")
        .update({ status: "running" })
        .eq("id", id)
        .eq("status", "pending")
        .select("id");
      if (error) throw new Error(`Could not claim search ${id}: ${error.message}`);
      return data.length === 1;
    },
    finish: (id, result) => write(id, { status: "done", result }),
    fail: (id, message) => write(id, { status: "failed", error: message }),
  };
}

export type PendingSearch = { row: SearchRow; rooms: RoomRow[] };

/**
 * The caller's own pending search and its rooms, read with the caller's
 * session, so row level security decides whose search it is. Null when the
 * caller has no such search; "not_pending" when it already ran.
 */
export async function loadPendingSearch(client: Client, id: string): Promise<PendingSearch | null | "not_pending"> {
  const { data: row, error } = await client
    .from("searches")
    .select("id, status, duration_minutes, attendees, room_items, complexity_weights, time_windows, curricula")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not read search ${id}: ${error.message}`);
  if (!row) return null;
  if (row.status !== "pending") return "not_pending";
  const codes = (row.room_items as { room_code: string }[]).map((item) => item.room_code);
  // The effective values (#69): the admins' capacity, class rules and overrides apply at once.
  const { data, error: roomsError } = await client.from("rooms_effective").select("code, capacity, complexity, active").in("code", codes);
  if (roomsError) throw new Error(`Could not read the rooms of search ${id}: ${roomsError.message}`);
  // A view's columns are all nullable in the generated types; the view never gives null for these.
  const rooms = data.map((room) => ({
    code: room.code!,
    capacity: room.capacity,
    complexity: room.complexity as Complexity,
    active: room.active === true,
  }));
  return { row, rooms };
}

/** A search store in memory, for tests and as the stand-in until the server key exists. */
export function createMemorySearchStore(): SearchStore & {
  add(id: string): void;
  get(id: string): { status: "pending" | "running" | "done" | "failed"; result?: StoredResult; error?: string } | undefined;
} {
  const rows = new Map<string, { status: "pending" | "running" | "done" | "failed"; result?: StoredResult; error?: string }>();
  const finishWith = (id: string, values: { status: "done" | "failed"; result?: StoredResult; error?: string }) => {
    if (rows.get(id)?.status === "running") rows.set(id, values);
  };
  return {
    add: (id) => void rows.set(id, { status: "pending" }),
    get: (id) => rows.get(id),
    async claim(id) {
      if (rows.get(id)?.status !== "pending") return false;
      rows.set(id, { status: "running" });
      return true;
    },
    finish: async (id, result) => finishWith(id, { status: "done", result }),
    fail: async (id, error) => finishWith(id, { status: "failed", error }),
  };
}
