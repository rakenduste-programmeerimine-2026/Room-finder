"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useSyncExternalStore, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { ADMIN_LOGIN_PATH, ADMIN_PATH, isAdminClaims, type AdminClaims } from "@/lib/supabase/admin-access";
import { error as errorText, field, label, primaryButton } from "./styles";

type Auth = Pick<SupabaseClient["auth"], "signInWithPassword" | "signOut">;

export const LOGIN_MESSAGES = {
  missing: "Sisesta e-post ja parool.",
  failed: "Sisselogimine ebaõnnestus. Kontrolli e-posti ja parooli.",
  notAdmin: "Sellel kontol ei ole administraatori õigusi.",
};

const noSubscribe = () => () => {};

/** False in the server HTML and while hydrating, true once React runs the form. */
function useHydrated() {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

/**
 * Admin sign-in with email and password (#72). It replaces the browser's
 * anonymous session; signing out gives the browser a new anonymous one later.
 * The button stays disabled until hydration and the form posts, so a native
 * submit never puts the email and password in the URL (#110).
 */
export function AdminLoginForm({ auth }: { auth?: Auth }) {
  const router = useRouter();
  const id = useId();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!email || !password) return setMessage(LOGIN_MESSAGES.missing);

    setBusy(true);
    setMessage(null);
    const client = auth ?? createClient().auth;
    try {
      const { data, error } = await client.signInWithPassword({ email, password });
      if (error || !data.session) return setMessage(LOGIN_MESSAGES.failed);
      const user = data.session.user;
      if (!isAdminClaims({ is_anonymous: user.is_anonymous, app_metadata: user.app_metadata } as AdminClaims)) {
        await client.signOut();
        return setMessage(LOGIN_MESSAGES.notAdmin);
      }
      router.replace(ADMIN_PATH);
      router.refresh();
    } catch {
      setMessage(LOGIN_MESSAGES.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form method="post" onSubmit={submit} noValidate className="flex w-full max-w-sm flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-email`} className={label}>
          E-post
        </label>
        <input id={`${id}-email`} name="email" type="email" autoComplete="username" className={field} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-password`} className={label}>
          Parool
        </label>
        <input id={`${id}-password`} name="password" type="password" autoComplete="current-password" className={field} />
      </div>
      {message && (
        <p role="alert" className={errorText}>
          {message}
        </p>
      )}
      <button type="submit" disabled={busy || !hydrated} className={primaryButton}>
        {busy ? "Login sisse…" : "Logi sisse"}
      </button>
    </form>
  );
}

/** Signs the admin out and goes back to the sign-in page (#72). */
export function AdminSignOutButton({ auth, className }: { auth?: Pick<Auth, "signOut">; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      await (auth ?? createClient().auth).signOut();
    } finally {
      setBusy(false);
      router.replace(ADMIN_LOGIN_PATH);
      router.refresh();
    }
  }

  return (
    <button type="button" onClick={signOut} disabled={busy} className={className}>
      Logi välja
    </button>
  );
}
