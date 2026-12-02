import type { Metadata } from "next";
import { AdminPanel } from "@/app/_components/admin-panel";

export const metadata: Metadata = {
  title: "Admin · Ruumileidja",
  robots: { index: false },
};

export default function AdminPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-6 py-8 md:px-12">
      <AdminPanel />
    </main>
  );
}
