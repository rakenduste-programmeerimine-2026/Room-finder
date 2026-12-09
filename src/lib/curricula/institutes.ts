/**
 * Where a curriculum is taught (#118): its university and institute, from the
 * `curriculum_institutes` table that tlu.ee's programme list filled, and its
 * building (#120). ASIO gives none of them (#48).
 */

/** What ASIO and the table do not tell (#48 Decisions: "\"teadmata\" now"). */
export const UNKNOWN = "teadmata";
export const DEFAULT_UNIVERSITY = "TLÜ";

export type Place = { university: string; institute: string };
export type InstituteRow = { code: string; university: string; institute: string };

/**
 * A programme's place: the row for its exact code, else for the code's base
 * before the first "-" or space (`KAALB-1sõ` → `KAALB`), else TLÜ and "teadmata".
 */
export function instituteOf(programmeCode: string, rows: ReadonlyMap<string, Place>): Place {
  return (
    rows.get(programmeCode) ??
    rows.get(programmeCode.split(/[- ]/)[0]) ?? { university: DEFAULT_UNIVERSITY, institute: UNKNOWN }
  );
}

/** The table's rows by code. */
export const byCode = (rows: readonly InstituteRow[]): Map<string, Place> =>
  new Map(rows.map(({ code, university, institute }) => [code, { university, institute }]));

/** The college, which is both an institute and a building (#120). */
export const COLLEGE = "Haapsalu kolledž";
export const MAIN_BUILDING = "Peamaja";

/** #120: "add haapsalu kolledž and peamaja to it as options"; everything not in the college is taught in Peamaja. */
export const buildingOf = (institute: string): string => (institute === COLLEGE ? COLLEGE : MAIN_BUILDING);
