/**
 * The admin's warning date (#82) on Supabase: `get_semester_safe_until()`, which anyone may call.
 * A read that fails is logged and treated as "not set", so the warning falls back to the
 * 2-month rule instead of failing the form or the search (#74 Unconfirmed decisions).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { getSupabaseEnv, hasSupabaseEnv } from "@/lib/supabase/env";
import { toUtcInstant } from "@/lib/rooms/sync";
import { unsetSafeUntil, type SafeUntilSetting } from "./warn-from";

export function supabaseSafeUntil(client: SupabaseClient<Database>): SafeUntilSetting {
  return {
    async read() {
      const { data, error } = await client.rpc("get_semester_safe_until");
      if (error) {
        console.error("Could not read the semester warning date; the fallback rule applies", error.message);
        return null;
      }
      return data ? toUtcInstant(data) : null;
    },
  };
}

/**
 * The setting read without a session (the anon role), so the answer is the same for everyone and
 * `/api/semester` may stay in the public CDN cache (#20 Unconfirmed decisions). Without Supabase
 * settings the fallback rule applies.
 */
export function publicSafeUntil(): SafeUntilSetting {
  if (!hasSupabaseEnv()) return unsetSafeUntil;
  const { url, publishableKey } = getSupabaseEnv();
  return supabaseSafeUntil(
    createClient<Database>(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }),
  );
}
