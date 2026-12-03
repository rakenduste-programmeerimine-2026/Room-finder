"use client";

import { createContext, use } from "react";
import { createClient } from "@/lib/supabase/client";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createEventTypesAdapter, createRoomsAdapter } from "./catalogue";
import { createCurriculaAdapter } from "./curricula";
import { createCsvFilesAdapter } from "./csv-files";
import type { Backend } from "./ports";
import { createRoomGroupsAdapter } from "./room-groups";
import { createRoomSyncAdapter } from "./room-sync";
import { createSearchesAdapter } from "./searches";
import { createSemesterAdapter } from "./semester";
import { createStubBackend } from "./stubs";

/**
 * The backend the app uses: the real adapters where they exist (rooms, event
 * types and room groups, #40 and #19; the semester's warning date, #20; the
 * curriculum catalogue, #48; the CSV check, #31; the room list's refresh, #55;
 * searches, #23), the stubs for the rest, except the ASIO estimate, whose pure
 * adapter both use (#50), PLACEHOLDER(#30). Without Supabase settings (tests, a
 * checkout with no .env.local) everything stays on the stubs.
 */
export function createBackend(): Backend {
  const stubs = createStubBackend();
  if (!hasSupabaseEnv()) return stubs;
  const client = () => createClient();
  return {
    ...stubs,
    rooms: createRoomsAdapter(client),
    roomSync: createRoomSyncAdapter(),
    eventTypes: createEventTypesAdapter(client),
    roomGroups: createRoomGroupsAdapter(client),
    semester: createSemesterAdapter(),
    curricula: createCurriculaAdapter(client),
    csvFiles: createCsvFilesAdapter(client),
    searches: createSearchesAdapter(client),
  };
}

/** How client components reach the backend. Tests pass their own value. */
export const BackendContext = createContext<Backend>(createBackend());

export function useBackend(): Backend {
  return use(BackendContext);
}
