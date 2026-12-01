/**
 * The real `Curricula` adapter (#48): ASIO's curriculum catalogue and course
 * search through GET /api/curricula and /api/courses. Written by the backend
 * role with the user's permission (#48 Decisions: "Yes, write and plug in
 * (Recommended)"). Both routes need the browser's anonymous session, so the
 * adapter makes sure it exists first (#40 Decisions: "Cookie session on page load").
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureAnonymousSession } from "@/lib/supabase/anonymous-session";
import type { AsioGroup, Course, Curricula } from "./ports";

async function read<T>(response: Response, fallback: string): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { error?: unknown }) | null;
  if (!response.ok || body === null) throw new Error(typeof body?.error === "string" ? body.error : fallback);
  return body;
}

/** `client` is called when first needed, so no browser client is made during server rendering. */
export function createCurriculaAdapter(
  client: () => Pick<SupabaseClient, "auth">,
  send: typeof fetch = (...args) => fetch(...args),
): Curricula {
  return {
    async list() {
      await ensureAnonymousSession(client());
      const { groups } = await read<{ groups: AsioGroup[] }>(await send("/api/curricula"), "Õppekavade lugemine ebaõnnestus.");
      return groups;
    },
    async searchCourses(query) {
      if ([...query.replace(/\s+/g, " ").trim()].length < 3) return [];
      await ensureAnonymousSession(client());
      const url = `/api/courses?q=${encodeURIComponent(query)}`;
      const { courses } = await read<{ courses: Course[] }>(await send(url), "Ainete otsing ebaõnnestus.");
      return courses;
    },
  };
}
