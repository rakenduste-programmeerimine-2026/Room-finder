"use client";

import { createContext, use } from "react";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import type { Admin } from "./admin";
import { createStubAdmin } from "./admin-stub";

const NOT_READY = "Admini paneel pole veel valmis.";

/**
 * PLACEHOLDER(#72, #74): with Supabase settings the panel stays closed until admins can sign in
 * (#72) and the admin Server Actions are merged (#74). A stand-in that seemed to save would mislead,
 * since a merge deploys. Then the real adapter calls the actions here and passes `adminContract`.
 */
const unavailable: Admin = {
  access: async () => "unavailable",
  rooms: () => Promise.reject(new Error(NOT_READY)),
  setRoomCapacity: () => Promise.reject(new Error(NOT_READY)),
  setRoomOverrides: () => Promise.reject(new Error(NOT_READY)),
  classRules: () => Promise.reject(new Error(NOT_READY)),
  saveClassRule: () => Promise.reject(new Error(NOT_READY)),
  eventTypeQueue: () => Promise.reject(new Error(NOT_READY)),
  decideEventType: () => Promise.reject(new Error(NOT_READY)),
  warnFrom: () => Promise.reject(new Error(NOT_READY)),
  setWarnFrom: () => Promise.reject(new Error(NOT_READY)),
};

/** Without Supabase settings (tests, a checkout with no .env.local) the panel runs on made-up data. */
export function createAdmin(): Admin {
  return hasSupabaseEnv() ? unavailable : createStubAdmin();
}

/** How the admin panel reaches the backend. Tests pass their own value. */
export const AdminContext = createContext<Admin>(createAdmin());

export function useAdmin(): Admin {
  return use(AdminContext);
}
