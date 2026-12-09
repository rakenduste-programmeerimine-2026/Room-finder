"use server";
/**
 * The admin panel's Server Actions (#74, used by #73). Each checks that the caller is an admin;
 * the store writes with the admin's own session under row level security, never the secret key.
 */
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import type { ClassRule } from "@/lib/rooms/classes";
import {
  handleClassRules,
  handleDecideEventType,
  handleEventTypeQueue,
  handleGetSemesterSafeUntil,
  handleListRooms,
  handleSaveClassRule,
  handleSetRoomCapacity,
  handleSetRoomOverrides,
  handleSetSemesterSafeUntil,
  NotConfiguredError,
  type AdminDeps,
} from "./server";
import type { RoomOverrides } from "./store";
import { createSupabaseAdminStore } from "./supabase-store";

async function deps(): Promise<AdminDeps> {
  if (!hasSupabaseEnv()) {
    return {
      userId: async () => null,
      store: () => {
        throw new NotConfiguredError("No Supabase settings on the server");
      },
    };
  }
  const client = await createClient();
  return {
    userId: async () => (await client.auth.getClaims()).data?.claims?.sub ?? null,
    store: () => createSupabaseAdminStore(client),
  };
}

export async function setRoomCapacity(code: string, capacity: number | null) {
  return handleSetRoomCapacity(await deps(), code, capacity);
}

export async function listEventTypeQueue() {
  return handleEventTypeQueue(await deps());
}

export async function decideEventType(eventType: string, decision: "approved" | "rejected") {
  return handleDecideEventType(await deps(), eventType, decision);
}

export async function listRooms() {
  return handleListRooms(await deps());
}

export async function getRoomClassRules() {
  return handleClassRules(await deps());
}

export async function saveRoomClassRule(asioClass: string, rule: ClassRule) {
  return handleSaveClassRule(await deps(), asioClass, rule);
}

export async function setRoomOverrides(code: string, overrides: RoomOverrides) {
  return handleSetRoomOverrides(await deps(), code, overrides);
}

export async function getSemesterSafeUntil() {
  return handleGetSemesterSafeUntil(await deps());
}

/** `at`: the UTC instant of the Tallinn midnight of the first warned day, or null to clear it. */
export async function setSemesterSafeUntil(at: string | null) {
  return handleSetSemesterSafeUntil(await deps(), at);
}
