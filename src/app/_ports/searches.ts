/**
 * The real `Searches` adapter (#23): saves the search with the user's
 * session, asks the server to run it, and reads its status. Written by the
 * backend role with the user's permission (#23 Decisions: "Backend writes it").
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous-session";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { Course, Curriculum, SearchInput, SearchResult, Searches, SearchStatus } from "./ports";

type Client = SupabaseClient<Database>;

/**
 * A search still running this long after it was claimed (`started_at`, set by a trigger, #57), or
 * still pending this long after it was created, has stopped (#23: "Tighten + stuck rule"). A rename
 * changes `updated_at` only, so it no longer restarts the clock.
 */
export const STUCK_AFTER_MS = 300_000;
export const STUCK_MESSAGE = "Otsing ei lõppenud ettenähtud aja jooksul. Proovi uuesti.";

type StoredCurriculum = {
  asio_id?: string;
  university: string;
  building: string;
  institute: string;
  degree_level: string;
  programme: string;
  specialisation?: string;
  courses?: Course[];
};

const toStoredCurriculum = (c: Curriculum): StoredCurriculum => ({
  asio_id: c.asioId,
  university: c.university,
  building: c.building,
  institute: c.institute,
  degree_level: c.degreeLevel,
  programme: c.programme,
  ...(c.specialisation ? { specialisation: c.specialisation } : {}),
  ...(c.courses?.length ? { courses: c.courses } : {}),
});

const fromStoredCurriculum = (c: StoredCurriculum): Curriculum => ({
  asioId: c.asio_id ?? "",
  university: c.university,
  building: c.building,
  institute: c.institute,
  degreeLevel: c.degree_level,
  programme: c.programme,
  ...(c.specialisation ? { specialisation: c.specialisation } : {}),
  ...(c.courses?.length ? { courses: c.courses } : {}),
});

type StoredResult = {
  best: { room_code: string; start: string; end: string; score: number } | null;
  unsuitable_groups: { curriculum: StoredCurriculum; course?: Course; conflicts: { start: string; end: string }[] }[];
  warnings?: "next_semester"[];
  checked_at?: string | null;
};

/** `searches.result` (data model 5.5) in the UI's terms. */
export function fromStoredResult(stored: StoredResult): SearchResult {
  return {
    best: stored.best && {
      roomCode: stored.best.room_code,
      start: stored.best.start,
      end: stored.best.end,
      score: stored.best.score,
    },
    unsuitableGroups: stored.unsuitable_groups.map((g) => ({
      curriculum: fromStoredCurriculum(g.curriculum),
      ...(g.course ? { course: g.course } : {}),
      conflicts: g.conflicts,
    })),
    warnings: stored.warnings ?? [],
    checkedAt: stored.checked_at ?? null, // PLACEHOLDER(#96): the backend does not store it yet
  };
}

export function createSearchesAdapter(
  client: () => Client,
  options: { fetch?: typeof fetch; now?: () => number } = {},
): Searches {
  const send = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const now = options.now ?? Date.now;

  return {
    async start(input: SearchInput) {
      await ensureAnonymousSession(client());
      const row = {
        name: input.name,
        event_type: input.eventType,
        duration_minutes: input.durationMinutes,
        attendees: input.attendees,
        room_items: input.roomCodes.map((room_code) => ({ room_code })),
        source_room_group_id: input.roomGroupId,
        complexity_weights: input.complexityWeights,
        time_windows: input.timeWindows as unknown as NonNullable<Json>,
        curricula: input.curricula ? (input.curricula.map(toStoredCurriculum) as unknown as Json) : null,
        source_curriculum_group_id: input.curriculumGroupId,
        csv_filename: input.csvFilename,
      };
      const insert = (values: typeof row) => client().from("searches").insert(values).select("id").single();
      let { data, error } = await insert(row);
      // A source group only remembers where the rooms or curricula came from (data model 4.3):
      // if it no longer exists, the search is saved without it rather than failing.
      if (error?.code === "23503" && error.message.includes("searches_source_")) {
        ({ data, error } = await insert({ ...row, source_room_group_id: null, source_curriculum_group_id: null }));
      }
      if (error || !data) throw new Error(`Otsingu salvestamine ebaõnnestus: ${error?.message ?? "no id"}`);

      const response = await send(`/api/searches/${data.id}/run`, { method: "POST" });
      if (response.status !== 202) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Otsingu käivitamine ebaõnnestus. Proovi uuesti.");
      }
      return data.id;
    },

    async status(id: string): Promise<SearchStatus> {
      const { data, error } = await client()
        .from("searches")
        .select("status, result, error, created_at, started_at")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(`Otsingu lugemine ebaõnnestus: ${error.message}`);
      if (!data) throw new Error(`Unknown search ${id}`);
      if (data.status === "done") return { status: "done", result: fromStoredResult(data.result as unknown as StoredResult) };
      if (data.status === "failed") return { status: "failed", error: data.error ?? STUCK_MESSAGE };
      if (now() - Date.parse(data.started_at ?? data.created_at) >= STUCK_AFTER_MS) return { status: "failed", error: STUCK_MESSAGE };
      return { status: data.status };
    },
  };
}
