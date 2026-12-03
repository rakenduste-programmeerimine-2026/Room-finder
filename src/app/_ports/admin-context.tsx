"use client";

import { createContext, use } from "react";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import type { Admin } from "./admin";
import { createAdminAdapter } from "./admin-actions";
import { createStubAdmin } from "./admin-stub";

/**
 * With Supabase settings, the backend's admin Server Actions (#74); they keep the panel closed
 * until the admin tables and sign-in exist (#72, #69, #87). Without them (tests, a checkout with
 * no .env.local) the panel runs on made-up data.
 */
export function createAdmin(): Admin {
  return hasSupabaseEnv() ? createAdminAdapter() : createStubAdmin();
}

/** How the admin panel reaches the backend. Tests pass their own value. */
export const AdminContext = createContext<Admin>(createAdmin());

export function useAdmin(): Admin {
  return use(AdminContext);
}
