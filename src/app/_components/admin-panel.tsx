"use client";

import { useEffect, useState } from "react";
import type { AdminAccess } from "@/app/_ports/admin";
import { useAdmin } from "@/app/_ports/admin-context";
import { AdminClassRules } from "./admin-class-rules";
import { AdminEventTypes } from "./admin-event-types";
import { AdminRooms } from "./admin-rooms";
import { AdminWarnFrom } from "./admin-warn-from";

type Access = AdminAccess | "checking" | "failed";

const CLOSED: Partial<Record<Access, string>> = {
  checking: "Kontrollin ligipääsu…",
  unavailable: "Admini sisselogimine pole veel valmis, seega paneel on suletud.",
  no_access: "Sul pole administraatori õigusi.",
  failed: "Ligipääsu ei õnnestunud kontrollida. Laadi leht uuesti.",
};

/** The admin panel (#73): room rules, room overrides, the event type queue and the warning date. */
export function AdminPanel() {
  const admin = useAdmin();
  const [access, setAccess] = useState<Access>("checking");
  useEffect(() => {
    let live = true;
    admin.access().then(
      (value) => live && setAccess(value),
      () => live && setAccess("failed"),
    );
    return () => {
      live = false;
    };
  }, [admin]);

  return (
    <>
      <header className="flex flex-col gap-1">
        <p className="text-xs text-ink-muted">Admin</p>
        <h1 className="text-3xl font-normal">Ruumide reeglid ja ürituse tüübid</h1>
      </header>
      {access === "admin" ? (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <AdminRooms />
          <div className="flex flex-col gap-6">
            <AdminEventTypes />
            <AdminWarnFrom />
            <AdminClassRules />
          </div>
        </div>
      ) : (
        <p role="status" className="bg-layer p-6 text-sm">
          {CLOSED[access]}
        </p>
      )}
    </>
  );
}
