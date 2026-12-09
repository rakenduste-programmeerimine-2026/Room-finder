import { Suspense } from "react";
import { AdminSessionBar } from "@/app/_components/admin-session-bar";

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
