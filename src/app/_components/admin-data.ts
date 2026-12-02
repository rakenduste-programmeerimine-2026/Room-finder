"use client";

import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import type { Admin } from "@/app/_ports/admin";
import { useAdmin } from "@/app/_ports/admin-context";

/** What the admin panel's sections share (#73). */
export const adminCard = "flex flex-col gap-4 bg-layer p-6";
export const adminHeading = "text-xl font-normal focus:outline-none";

/** What a section says while its data is not there. */
export const loadingText = (data: unknown, loading: string) => (data === "failed" ? "Laadimine ebaõnnestus." : loading);

/**
 * What one panel section reads, again after every save. `read` must be a module-level function,
 * so the effect runs only on a reload; a late answer after the section is gone is ignored.
 */
export function useAdminData<T>(read: (admin: Admin) => Promise<T>, failed: string): [T | null | "failed", () => void] {
  const admin = useAdmin();
  const [data, setData] = useState<T | null | "failed">(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    read(admin).then(
      (value) => live && setData(value),
      () => {
        if (!live) return;
        setData((old) => (old === null ? "failed" : old));
        toast.error(failed, { toastId: failed, autoClose: false });
      },
    );
    return () => {
      live = false;
    };
  }, [admin, read, failed, version]);
  return [data, () => setVersion((v) => v + 1)];
}

/** Runs a save; says so in a toast, or shows the backend's message. True when it saved. */
export async function adminSave(action: () => Promise<void>, done: string): Promise<boolean> {
  try {
    await action();
    toast.success(done);
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Salvestamine ebaõnnestus.", { autoClose: false });
    return false;
  }
}
