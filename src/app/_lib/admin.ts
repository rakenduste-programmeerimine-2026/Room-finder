/** The admin's room capacity (#49, #74): a whole number, as the attendee limit of a search allows. */
export const ROOM_CAPACITY = { min: 1, max: 10_000 } as const;

export type CapacityInput = { ok: true; capacity: number | null } | { ok: false };

/** A capacity field's text: empty clears the admin's value; otherwise a whole number in range. */
export function parseCapacity(text: string): CapacityInput {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true, capacity: null };
  if (!/^\d{1,5}$/.test(trimmed)) return { ok: false };
  const capacity = Number(trimmed);
  return capacity >= ROOM_CAPACITY.min && capacity <= ROOM_CAPACITY.max ? { ok: true, capacity } : { ok: false };
}
