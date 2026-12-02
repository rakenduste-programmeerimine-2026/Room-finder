"use client";

import { useId, useRef, useState } from "react";
import { COMPLEXITY_LABELS, COMPLEXITY_ORDER } from "@/app/_lib/complexity";
import type { Admin, ClassRule } from "@/app/_ports/admin";
import { useAdmin } from "@/app/_ports/admin-context";
import type { Complexity } from "@/app/_ports/ports";
import { adminCard, adminHeading, adminSave, loadingText, useAdminData } from "./admin-data";
import { field, helper, label, primaryButton } from "./styles";

const readRules = (admin: Admin) => admin.classRules();

/** The room class rules (#68): what each ASIO class gives its rooms, unless a room overrides it. */
export function AdminClassRules() {
  const [rules, reload] = useAdminData(readRules, "Klasside reegleid ei õnnestunud laadida.");
  const id = useId();
  const classes = Object.keys(rules === null || rules === "failed" ? {} : rules).sort((a, b) => a.localeCompare(b, "et"));

  return (
    <section aria-labelledby={`${id}-heading`} className={adminCard}>
      <h2 id={`${id}-heading`} className={adminHeading}>Ruumiklasside reeglid</h2>
      <p className={helper}>
        Klassi reegel kehtib selle klassi ruumidele, kui ruumil pole oma väärtust. ASIO tärniga ruumi piirangud jäävad alles.
      </p>
      {rules === null || rules === "failed" ? (
        <p role="status" className={helper}>{loadingText(rules, "Laadin reegleid…")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {classes.map((asioClass) => (
            <ClassRuleRow key={asioClass} asioClass={asioClass} rule={rules[asioClass]} onSaved={reload} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ClassRuleRow({ asioClass, rule, onSaved }: { asioClass: string; rule: ClassRule; onSaved: () => void }) {
  const admin = useAdmin();
  const [complexity, setComplexity] = useState<Complexity | "">(rule.complexity ?? "");
  const [restricted, setRestricted] = useState(rule.restricted);
  const [synced, setSynced] = useState(rule.synced);
  const [pending, setPending] = useState(false);
  const firstField = useRef<HTMLSelectElement>(null);
  const next: ClassRule = { complexity: complexity || null, restricted, synced };
  const changed = next.complexity !== rule.complexity || restricted !== rule.restricted || synced !== rule.synced;

  async function save() {
    setPending(true);
    const saved = await adminSave(() => admin.saveClassRule(asioClass, next), `Klassi ${asioClass} reegel on salvestatud.`);
    setPending(false);
    if (!saved) return;
    onSaved();
    firstField.current?.focus(); // the button turns off: keep the place
  }

  return (
    <li className="flex flex-wrap items-end gap-3 border-b border-subtle pb-3">
      <span className="w-24 pb-2 text-sm font-semibold">{asioClass}</span>
      <label className="flex flex-col gap-1">
        <span className={label}>Broneerimise viis</span>
        <select
          ref={firstField}
          value={complexity}
          onChange={(e) => setComplexity(e.target.value as Complexity | "")}
          aria-label={`${asioClass}: broneerimise viis`}
          className={field}
        >
          <option value="">Sünkroonimine ei määra</option>
          {COMPLEXITY_ORDER.map((c) => (
            <option key={c} value={c}>
              {COMPLEXITY_LABELS[c]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex h-10 items-center gap-2 text-sm">
        <input type="checkbox" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} aria-label={`${asioClass}: kasutuspiirangud`} />
        Piirangud
      </label>
      <label className="flex h-10 items-center gap-2 text-sm">
        <input type="checkbox" checked={synced} onChange={(e) => setSynced(e.target.checked)} aria-label={`${asioClass}: sünkroonitakse`} />
        Sünkroonitakse
      </label>
      <button
        type="button"
        onClick={save}
        disabled={pending || !changed}
        aria-label={`Salvesta klass ${asioClass}`}
        className={primaryButton}
      >
        {pending ? "Salvestan…" : "Salvesta"}
      </button>
    </li>
  );
}
