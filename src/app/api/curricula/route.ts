/**
 * GET /api/curricula (#48): ASIO's curriculum catalogue for the picker, as the
 * `Curricula` port's groups. Needs the browser's anonymous session, like the
 * other reads (#40). ASIO gives no university, institute or building (#48): the
 * first two come from `curriculum_institutes` (#118), the building follows from
 * the institute (#120). A group's courses come from the typed course search
 * instead (#48 Decisions: "Typed course search"). The browser never keeps the
 * answer, so a deploy or an admin's edit shows at once (#120); ASIO's
 * catalogue is cached on the server.
 */
import type { AsioGroup } from "@/app/_ports/ports";
import { catalogueGroups } from "@/lib/asio/catalogue-server";
import { buildingOf, byCode, instituteOf, type InstituteRow, type Place } from "@/lib/curricula/institutes";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

/** The table's rows; none if it cannot be read, so the picker still works with "teadmata" (#118). */
async function places(supabase: Client): Promise<Map<string, Place>> {
  try {
    const { data, error } = await supabase.from("curriculum_institutes").select("code, university, institute");
    if (error) throw error;
    return byCode(data satisfies InstituteRow[]);
  } catch (error) {
    console.error("Curriculum institutes could not be read", error);
    return new Map();
  }
}

export async function GET(): Promise<Response> {
  await connection(); // per request: it reads the session, so it is never prerendered at build time
  const supabase = await createClient();
  if (!(await supabase.auth.getClaims()).data?.claims?.sub) {
    return Response.json({ error: "Seanss puudub. Laadi leht uuesti." }, { status: 401 });
  }
  try {
    const [catalogue, rows] = await Promise.all([catalogueGroups(), places(supabase)]);
    const groups: AsioGroup[] = catalogue.map((group) => {
      const place = instituteOf(group.programmeCode, rows);
      return {
        asioId: group.code,
        name: group.name,
        programmeCode: group.programmeCode,
        ...place,
        building: buildingOf(place.institute),
        degreeLevel: group.degreeLevel,
        programme: group.programme,
        ...(group.specialisation ? { specialisation: group.specialisation } : {}),
        courses: [],
      };
    });
    return Response.json({ groups }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Curriculum catalogue failed", error);
    return Response.json({ error: "Õppekavade nimekirja ei saanud ASIO-st lugeda. Proovi hiljem uuesti." }, { status: 502 });
  }
}
