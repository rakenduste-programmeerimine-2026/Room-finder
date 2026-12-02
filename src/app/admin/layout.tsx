import { Suspense } from "react";
import { AdminSignOutButton } from "@/app/_components/admin-login-form";
import { ghostButton } from "@/app/_components/styles";
import { isAdminClaims, type AdminClaims } from "@/lib/supabase/admin-access";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/** Who is signed in on the admin pages, with "Logi välja" (#72). The proxy keeps non-admins out. */
async function AdminSessionBar() {
  if (!hasSupabaseEnv()) return null;
  const { data } = await (await createClient()).auth.getClaims();
  const claims = data?.claims;
  if (!isAdminClaims(claims as AdminClaims)) return null;
  const email = typeof claims?.email === "string" ? claims.email : "";

  return (
    <div className="flex items-center justify-end gap-3 bg-layer px-6 py-1 text-xs text-ink-muted md:px-12">
      <span>Sisse logitud administraatorina{email ? ` · ${email}` : ""}</span>
      <AdminSignOutButton className={ghostButton} />
    </div>
  );
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <Suspense fallback={null}>
        <AdminSessionBar />
      </Suspense>
      {children}
    </>
  );
}
