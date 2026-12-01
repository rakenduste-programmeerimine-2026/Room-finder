/**
 * GET /api/semester (#20): the instant from which requested times get the
 * next-semester warning, for the UI's `Semester` port. The same for everyone
 * and not personal, so it needs no session and may sit briefly in the CDN
 * (#20 Unconfirmed decisions: 5 minutes, so a new admin date or a 1 Dec / 1 Jul
 * boundary shows soon). The search sets its own warning on the server (#23).
 */
import { connection } from "next/server";
import { nextWarnFrom, unsetSafeUntil } from "@/lib/semester/warn-from";

export async function GET(): Promise<Response> {
  await connection(); // per request: the answer depends on the current time
  const now = new Date().toISOString().slice(0, 19) + "Z";
  try {
    const nextStart = await nextWarnFrom(unsetSafeUntil, now); // PLACEHOLDER(#82): the admin's stored date
    return Response.json({ nextStart }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60" } });
  } catch (error) {
    console.error("Semester warning date failed", error);
    return Response.json({ error: "Järgmise poolaasta algust ei õnnestunud leida." }, { status: 500 });
  }
}
