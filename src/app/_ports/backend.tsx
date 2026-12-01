"use client";

import { createContext, use } from "react";
import { createClient } from "@/lib/supabase/client";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createEventTypesAdapter, createRoomsAdapter } from "./catalogue";
import { createCurriculaAdapter } from "./curricula";
import type { Backend } from "./ports";
import { createRoomGroupsAdapter } from "./room-groups";
import { createStubBackend } from "./stubs";

/**
 * The backend the app uses: the real adapters where they exist (rooms, event
 * types and room groups, #40 and #19; the curriculum catalogue, #48), the stubs
 * for the rest, PLACEHOLDER(#20, #23, #30, #31). Without Supabase settings (tests, a
 * checkout with no .env.local) everything stays on the stubs.
 */
export function createBackend(): Backend {
  const stubs = createStubBackend();
  if (!hasSupabaseEnv()) return stubs;
  const client = () => createClient();
  return {
    ...stubs,
    rooms: createRoomsAdapter(client),
    eventTypes: createEventTypesAdapter(client),
    roomGroups: createRoomGroupsAdapter(client),
    curricula: createCurriculaAdapter(client),
  };
}

/** How client components reach the backend. Tests pass their own value. */
export const BackendContext = createContext<Backend>(createBackend());

export function useBackend(): Backend {
  return use(BackendContext);
}
