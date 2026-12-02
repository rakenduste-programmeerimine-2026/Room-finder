"use client";

import { useEffect, useId, useRef, useState } from "react";
import { count } from "@/app/_lib/format";
import type { Admin, EventTypeDecision } from "@/app/_ports/admin";
import { useAdmin } from "@/app/_ports/admin-context";
import { adminCard, adminHeading, adminSave, loadingText, useAdminData } from "./admin-data";
import { ghostButton, helper, primaryButton } from "./styles";

const readQueue = (admin: Admin) => admin.eventTypeQueue();

const ASK: Record<EventTypeDecision, (type: string) => string> = {
  approved: (type) => `Kinnitad tüübi „${type}“: seda hakatakse kõigile soovitama.`,
  rejected: (type) => `Lükkad tüübi „${type}“ tagasi: seda ei soovitata teistele.`,
};
const DONE: Record<EventTypeDecision, (type: string) => string> = {
  approved: (type) => `Tüüp „${type}“ on kinnitatud.`,
  rejected: (type) => `Tüüp „${type}“ on tagasi lükatud.`,
};

/**
 * New event types used by at least 2 users (#87). A decision cannot be undone (#74), so it asks
 * once more in place (docs/automata/admin-panel.md).
 */
export function AdminEventTypes() {
  const admin = useAdmin();
  const [queue, reload] = useAdminData(readQueue, "Ürituse tüüpide järjekorda ei õnnestunud laadida.");
  const [asking, setAsking] = useState<{ eventType: string; decision: EventTypeDecision } | null>(null);
  const [pending, setPending] = useState(false);
  const id = useId();
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** Where focus goes once the buttons it was on are gone: a button's label, or the heading. */
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    if (asking) return section.current?.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
    const target = focusNext.current;
    focusNext.current = null;
    if (target === "heading") heading.current?.focus();
    else if (target) section.current?.querySelector<HTMLButtonElement>(`button[aria-label="${CSS.escape(target)}"]`)?.focus();
  }, [asking, queue]);

  function ask(eventType: string, decision: EventTypeDecision, label: string) {
    focusNext.current = label;
    setAsking({ eventType, decision });
  }

  async function decide() {
    if (!asking) return;
    setPending(true);
    const { eventType, decision } = asking;
    const saved = await adminSave(() => admin.decideEventType(eventType, decision), DONE[decision](eventType));
    setPending(false);
    if (saved) focusNext.current = "heading"; // the type leaves the list
    setAsking(null);
    if (saved) reload();
  }

  return (
    <section ref={section} aria-labelledby={`${id}-heading`} className={adminCard}>
      <h2 ref={heading} id={`${id}-heading`} tabIndex={-1} className={adminHeading}>Uued ürituse tüübid</h2>
      <p className={helper}>Tüüp, mida on kasutanud vähemalt 2 kasutajat, ootab otsust. Otsust ei saa tagasi võtta.</p>
      {queue === null || queue === "failed" ? (
        <p role="status" className={helper}>{loadingText(queue, "Laadin järjekorda…")}</p>
      ) : queue.length === 0 ? (
        <p className="text-sm">Järjekord on tühi.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {queue.map(({ eventType, users }) => (
            <li key={eventType} className="flex flex-col gap-2 border-b border-subtle pb-3">
              <p className="text-sm">
                <span className="font-semibold">{eventType}</span> · {count(users, "kasutaja", "kasutajat")}
              </p>
              {asking?.eventType === eventType ? (
                <div role="group" aria-label={`Kinnita otsus: ${eventType}`} className="flex flex-wrap items-center gap-2">
                  <p className="w-full text-sm">{ASK[asking.decision](eventType)}</p>
                  <button type="button" onClick={decide} disabled={pending} className={primaryButton}>
                    {pending ? "Salvestan…" : asking.decision === "approved" ? "Jah, kinnita" : "Jah, lükka tagasi"}
                  </button>
                  <button type="button" data-cancel onClick={() => setAsking(null)} disabled={pending} className={ghostButton}>
                    Loobu
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button type="button" onClick={() => ask(eventType, "approved", `Kinnita ${eventType}`)} aria-label={`Kinnita ${eventType}`} className={ghostButton}>
                    Kinnita
                  </button>
                  <button type="button" onClick={() => ask(eventType, "rejected", `Lükka tagasi ${eventType}`)} aria-label={`Lükka tagasi ${eventType}`} className={ghostButton}>
                    Lükka tagasi
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
