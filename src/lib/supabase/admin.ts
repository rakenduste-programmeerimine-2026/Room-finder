import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/**
 * Supabase client with the secret key (#57), for server code that writes what
 * clients may not: a search's status, result and error (#23) and the room-list
 * sync (#54). It bypasses row level security, so never hand its data to a
 * client without checking whose it is.
 *
 * `server-only` fails the build if a Client Component imports this file. The
 * key is read lazily, inside the function, so `next build` works without it
 * (e.g. in CI). Create one per request or task; it keeps no session.
 */
export function createAdminClient(): SupabaseClient<Database> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!url || !secretKey) {
    throw new Error(
      "Supabase server env missing: set NEXT_PUBLIC_SUPABASE_URL and " +
        "SUPABASE_SECRET_KEY in the server environment (the shell locally, " +
        "Vercel env when deployed; see README). Never put the secret key in " +
        ".env.local or a NEXT_PUBLIC_ variable.",
    );
  }
  if (!secretKey.startsWith("sb_secret_")) {
    throw new Error(
      "SUPABASE_SECRET_KEY must be a Supabase secret key (sb_secret_…), " +
        "not the publishable key or a legacy JWT key.",
    );
  }

  return createClient<Database>(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
