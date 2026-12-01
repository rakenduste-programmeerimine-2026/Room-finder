/**
 * GET /api/curricula (#48): ASIO's curriculum catalogue for the picker, as the
 * `Curricula` port's groups. Needs the browser's anonymous session, like the
 * other reads (#40). ASIO gives no institute or building (#48 Decisions:
 * "\"teadmata\" now, admins fill later (Recommended)"), and a group's courses
 * come from the typed course search instead ("Typed course search").
 */
import type { AsioGroup } from "@/app/_ports/ports";
import { catalogueGroups } from "@/lib/asio/catalogue-server";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** PLACEHOLDER(#73): until admins fill a table by code prefix. */
const UNKNOWN = "teadmata";

export async function GET(): Promise<Response> {
  await connection(); // per request: it reads the session, so it is never prerendered at build time
  const supabase = await createClient();
  if (!(await supabase.auth.getClaims()).data?.claims?.sub) {
    return Response.json({ error: "Seanss puudub. Laadi leht uuesti." }, { status: 401 });
  }
  try {
    const groups: AsioGroup[] = (await catalogueGroups()).map((group) => ({
      asioId: group.code,
      name: group.name,
      programmeCode: group.programmeCode,
      university: "TLÜ",
      building: UNKNOWN,
      institute: UNKNOWN,
      degreeLevel: group.degreeLevel,
      programme: group.programme,
      ...(group.specialisation ? { specialisation: group.specialisation } : {}),
      courses: [],
    }));
    return Response.json({ groups }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (error) {
    console.error("Curriculum catalogue failed", error);
    return Response.json({ error: "Õppekavade nimekirja ei saanud ASIO-st lugeda. Proovi hiljem uuesti." }, { status: 502 });
  }
}
