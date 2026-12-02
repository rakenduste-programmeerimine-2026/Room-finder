import type { Metadata } from "next";
import { AdminLoginForm } from "@/app/_components/admin-login-form";

export const metadata: Metadata = {
  title: "Admini sisselogimine · Ruumileidja",
  robots: { index: false },
};

/** Sign-in for admins only (#72); everyone else uses the app anonymously. */
export default function AdminLoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-6 py-8 md:px-12">
      <h1 className="text-3xl font-normal">Admini sisselogimine</h1>
      <p className="text-sm text-ink-muted">Ruumide ja ürituse tüüpide haldus on ainult administraatoritele.</p>
      <AdminLoginForm />
    </main>
  );
}
