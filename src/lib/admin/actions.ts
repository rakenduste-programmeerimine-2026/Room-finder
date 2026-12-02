"use server";
/**
 * The admin panel's Server Actions (#74, used by #73). Each checks that the caller is an admin;
 * the store writes with the admin's own session under row level security, never the secret key.
 */
import { createClient } from "@/lib/supabase/server";
import type { ClassRule } from "@/lib/rooms/classes";
import {
  handleClassRules,
  handleDecideEventType,
  handleEventTypeQueue,
  handleListRooms,
  handleSaveClassRule,
  handleSetRoomCapacity,
  handleSetRoomOverrides,
  NotConfiguredError,
  type AdminDeps,
} from "./server";
import type { AdminStore, RoomOverrides } from "./store";

async function deps(): Promise<AdminDeps> {
  const client = await createClient();
  return {
    userId: async () => (await client.auth.getClaims()).data?.claims?.sub ?? null,
    store: (): AdminStore => {
      // PLACEHOLDER(#72, #69, #87): the Supabase adapter needs the admins list and is_admin(), the
      // rooms.capacity_override column and the event type reviews; it must pass adminStoreContract.
      throw new NotConfiguredError("The admin tables (#72, #69, #87) do not exist yet");
    },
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
