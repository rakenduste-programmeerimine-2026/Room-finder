"use client";

import { useId, useRef, useState } from "react";
import { parseCapacity } from "@/app/_lib/admin";
import { COMPLEXITY_LABELS, COMPLEXITY_ORDER } from "@/app/_lib/complexity";
import type { Admin, AdminRoom } from "@/app/_ports/admin";
import { useAdmin } from "@/app/_ports/admin-context";
import type { Complexity } from "@/app/_ports/ports";
import { adminCard, adminHeading, adminSave, loadingText, useAdminData } from "./admin-data";
import { error, field, helper, label, primaryButton } from "./styles";

const SHOWN = 20;
const readRooms = (admin: Admin) => admin.rooms();

/** Unknown capacity first, since such rooms are left out of searches with an attendee count (#49). */
const order = (a: AdminRoom, b: AdminRoom) =>
  Number(b.capacity === null) - Number(a.capacity === null) || a.code.localeCompare(b.code, "et");

/** Rooms: the admin's capacity and overrides, found by code (#73). */
export function AdminRooms() {
  const [rooms, reload] = useAdminData(readRooms, "Ruume ei õnnestunud laadida.");
  const [query, setQuery] = useState("");
  const id = useId();
  const wanted = query.trim().toLocaleLowerCase("et");
  const found = (rooms === null || rooms === "failed" ? [] : rooms).filter((r) => r.code.toLocaleLowerCase("et").includes(wanted)).sort(order);

  return (
    <section aria-labelledby={`${id}-heading`} className={adminCard}>
      <h2 id={`${id}-heading`} className={adminHeading}>Ruumid</h2>
      <label className="flex flex-col gap-1">
        <span className={label}>Otsi ruumi koodi järgi</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={field} />
      </label>
      <p role="status" className={helper}>
        {rooms === null || rooms === "failed"
          ? loadingText(rooms, "Laadin ruume…")
          : `Leitud ${found.length} ruumi${found.length > SHOWN ? `, näitan esimest ${SHOWN}` : ""}. Teadmata mahutavusega ruumid on eespool.`}
      </p>
      <ul className="flex flex-col gap-3">
        {found.slice(0, SHOWN).map((room) => (
          <AdminRoomRow key={room.code} room={room} onSaved={reload} />
        ))}
      </ul>
    </section>
  );
}

const restrictedValue = (value: boolean | null) => (value === null ? "" : value ? "jah" : "ei");

function AdminRoomRow({ room, onSaved }: { room: AdminRoom; onSaved: () => void }) {
  const admin = useAdmin();
  const id = useId();
  const [capacityText, setCapacityText] = useState(room.capacityOverride?.toString() ?? "");
  const [complexity, setComplexity] = useState<Complexity | "">(room.complexityOverride ?? "");
  const [restricted, setRestricted] = useState(restrictedValue(room.restrictedOverride));
  const [pending, setPending] = useState(false);
  const capacityField = useRef<HTMLInputElement>(null);

  const capacity = parseCapacity(capacityText);
  const capacityChanged = capacity.ok && capacity.capacity !== room.capacityOverride;
  const overrides = { complexity: complexity || null, restricted: restricted === "" ? null : restricted === "jah" };
  const overridesChanged = overrides.complexity !== room.complexityOverride || overrides.restricted !== room.restrictedOverride;

  async function save() {
    setPending(true);
    const saved = await adminSave(async () => {
      if (capacity.ok && capacityChanged) await admin.setRoomCapacity(room.code, capacity.capacity);
      if (overridesChanged) await admin.setRoomOverrides(room.code, overrides);
    }, `Ruum ${room.code} on salvestatud.`);
    setPending(false);
    if (!saved) return;
    onSaved();
    capacityField.current?.focus(); // the button turns off, and the row may move: keep the place
  }

  return (
    <li className="flex flex-col gap-2 border-b border-subtle pb-3">
      <p className="text-sm">
        <span className="font-semibold">{room.code}</span>
        {room.asioClass && <span className="text-ink-muted"> · {room.asioClass}</span>}
        {" · "}
        {room.capacity === null ? "mahutavus teadmata" : `${room.capacity} kohta`}
        {" · "}
        {COMPLEXITY_LABELS[room.complexity]}
        {room.restricted && " · kehtivad kasutuspiirangud"}
        {!room.active && " · otsingus ei kasutata"}
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1">
            <span className={label}>Mahutavus</span>
            <input
            ref={capacityField}
            inputMode="numeric"
            value={capacityText}
            onChange={(e) => setCapacityText(e.target.value)}
            aria-invalid={!capacity.ok}
            aria-describedby={`${id}-capacity`}
            className={field}
            />
          </label>
          <span id={`${id}-capacity`} className={capacity.ok ? helper : error}>
            {capacity.ok ? "Tühi: ASIO andmed." : "Täisarv 1–10 000 või tühi."}
          </span>
        </div>
        <label className="flex flex-col gap-1">
          <span className={label}>Broneerimise viis</span>
          <select value={complexity} onChange={(e) => setComplexity(e.target.value as Complexity | "")} className={field}>
            <option value="">Klassi reegel</option>
            {COMPLEXITY_ORDER.map((c) => (
              <option key={c} value={c}>
                {COMPLEXITY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1">
            <span className={label}>Kasutuspiirangud</span>
            <select
              value={restricted}
              onChange={(e) => setRestricted(e.target.value)}
              aria-describedby={room.ownRestricted ? `${id}-own` : undefined}
              className={field}
            >
              <option value="">Klassi reegel</option>
              <option value="jah">Jah</option>
              <option value="ei">Ei</option>
            </select>
          </label>
          {room.ownRestricted && (
            <span id={`${id}-own`} className={helper}>
              ASIO märgib ruumi tärniga: piirangud jäävad.
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={save}
        disabled={pending || !capacity.ok || !(capacityChanged || overridesChanged)}
        aria-label={`Salvesta ${room.code}`}
        className={`${primaryButton} self-start`}
      >
        {pending ? "Salvestan…" : "Salvesta"}
      </button>
    </li>
  );
}
