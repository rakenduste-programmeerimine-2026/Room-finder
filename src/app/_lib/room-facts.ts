/**
 * What a room's code and ASIO class say about it, and how to book it (#71). The source is
 * `docs/asio/room-classes.md`: what ASIO and the booking guides say, read on 2026-12-01.
 */

/**
 * Only the prefixes seen in ASIO: A, M and N. S, T and V are probably Silva, Terra and Vita, but that
 * is our understanding, not seen, so they get no name until it is confirmed. Li12 and ELU are not known.
 */
const BUILDINGS: Record<string, string> = { A: "Astra", M: "Mare", N: "Nova" };

/** The building a room code starts with ("A-002" → "Astra"), or null if it is not known. */
export function buildingOf(code: string): string | null {
  const dash = code.indexOf("-");
  return dash > 0 ? (BUILDINGS[code.slice(0, dash)] ?? null) : null;
}

/** ASIO's legend for its room classes ("Ressursi klass"), in the singular. */
const CLASSES: Record<string, string> = {
  ARV: "arvutiklass",
  AUDyle100: "auditoorium üle 100 koha",
  NOU: "nõupidamisruum",
  RAK: "Rakvere kolledž",
  SPE: "spetsiaalotstarbeline ruum",
  VÄLIS: "ülikooliväline tegevuskoht",
  ÜLD: "üldruum",
};

/** A room class in words ("AUD31-40" → "auditoorium 31–40 kohta"); an unknown class as ASIO writes it. */
export function classWords(asioClass: string): string {
  const band = /^AUD(\d+)-(\d+)$/.exec(asioClass);
  return band ? `auditoorium ${band[1]}–${band[2]} kohta` : (CLASSES[asioClass] ?? asioClass);
}

/**
 * A restricted room: ASIO's legend ("kasutuspiirangud") and the manual's advice, 3.1. Not "erikasutuses":
 * the manual means a room with its own "*", but `restricted` also follows the class rule and the admin.
 */
export const RESTRICTED_HINT = "Ruumil kehtivad kasutuspiirangud: enne broneerimist küsi, kas aeg sobib.";

/** Whom to ask: the ASIO manual (2018), 2.2.3. */
export const BOOKING_ROUTES = [
  "Õppetöö: instituudi õppenõustaja.",
  "Instituudi muu üritus: instituudi sekretariaat.",
  "Muu üritus: ülikooli konverentsikeskus.",
];

/** The student union's room booking guide, for its own units. */
export const STUDENT_UNION_RULES = [
  "Broneeri üliõpilasesinduse vormiga vähemalt 3 tööpäeva enne üritust; kontrolli enne mASIOst, et ruum on vaba.",
  "Tehnikat küsi samuti vähemalt 3 tööpäeva ette.",
  "Kirjelda üritust täpselt: „koosviibimine“ ei sobi.",
  "Mitu kuupäeva samas ruumis: üks vorm, kuupäevad kommentaari.",
  "Vita pallisaal: lepi enne kokku spordiklubiga. Astra aatrium õhtul: kõigi instituutide haldusjuhtide nõusolek.",
];
