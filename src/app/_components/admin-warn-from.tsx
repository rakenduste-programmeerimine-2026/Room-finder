"use client";

import { useId, useState } from "react";
import { formatTallinnDate, tallinnDateOf, tallinnDay, type UtcInstant } from "@/app/_lib/time/tallinn";
import type { Admin } from "@/app/_ports/admin";
import { useAdmin } from "@/app/_ports/admin-context";
import { adminCard, adminHeading, adminSave, useAdminData } from "./admin-data";
import { error, field, ghostButton, helper, label, primaryButton } from "./styles";

const readWarnFrom = (admin: Admin) => admin.warnFrom().then((at) => ({ at }));

/**
 * The first day whose times get the next-semester warning (#20 Decisions: "Admin sets a date",
 * "Warning from that day"). The field holds a Tallinn date; the port gets that day's midnight in UTC.
 */
export function AdminWarnFrom() {
  const [current, reload] = useAdminData(readWarnFrom, "Hoiatuse kuupäeva ei õnnestunud laadida.");
  const id = useId();

  return (
    <section aria-labelledby={`${id}-heading`} className={adminCard}>
      <h2 id={`${id}-heading`} className={adminHeading}>Järgmise poolaasta hoiatus</h2>
      {current === null ? (
        <p role="status" className={helper}>Laadin kuupäeva…</p>
      ) : (
        <WarnFromForm key={current.at ?? ""} at={current.at} onSaved={reload} />
      )}
    </section>
  );
}

function WarnFromForm({ at, onSaved }: { at: UtcInstant | null; onSaved: () => void }) {
  const admin = useAdmin();
  const id = useId();
  const [date, setDate] = useState(at === null ? "" : tallinnDateOf(at));
  const [pending, setPending] = useState(false);
  const day = date === "" ? null : tallinnDay(date);

  async function save(next: UtcInstant | null) {
    setPending(true);
    const saved = await adminSave(
      () => admin.setWarnFrom(next),
      next === null ? "Hoiatuse kuupäev on eemaldatud." : `Hoiatus algab ${formatTallinnDate(next)}.`,
    );
    setPending(false);
    if (saved) onSaved();
  }

  return (
    <>
      <p className="text-sm">
        {at === null ? "Kuupäeva pole: kehtib vaikereegel." : `Praegu: hoiatus alates ${formatTallinnDate(at)}.`}
      </p>
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1">
          <span className={label}>Hoiatus alates</span>
          <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          aria-invalid={date !== "" && day === null}
          aria-describedby={`${id}-help`}
          className={field}
          />
        </label>
        <span id={`${id}-help`} className={date !== "" && day === null ? error : helper}>
          {date !== "" && day === null
            ? "Vigane kuupäev."
            : "Sellest päevast alates saavad otsitud ajad hoiatuse, et õppetöö võib ruumi üle võtta. Kui kuupäev puudub või on möödas, saab järgmise poolaasta aeg hoiatuse kuni 2 kuud enne poolaasta algust."}
        </span>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => day && save(day.start)}
          disabled={pending || day === null || day.start === at}
          className={primaryButton}
        >
          {pending ? "Salvestan…" : "Salvesta kuupäev"}
        </button>
        {at !== null && (
          <button type="button" onClick={() => save(null)} disabled={pending} className={ghostButton}>
            Eemalda kuupäev
          </button>
        )}
      </div>
    </>
  );
}
