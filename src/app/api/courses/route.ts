/**
 * GET /api/courses?q=… (#48): ASIO's course search by code or name (#48
 * Decisions: "Typed course search"). Needs the browser's anonymous session.
 * Fewer than 3 characters: no courses, without asking ASIO.
 */
import { prepareCourseQuery } from "@/lib/asio/catalogue";
import { searchCourses } from "@/lib/asio/catalogue-server";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request): Promise<Response> {
  await connection(); // per request: it reads the session, so it is never prerendered at build time
  const supabase = await createClient();
  if (!(await supabase.auth.getClaims()).data?.claims?.sub) {
    return Response.json({ error: "Seanss puudub. Laadi leht uuesti." }, { status: 401 });
  }
  const query = prepareCourseQuery(new URL(request.url).searchParams.get("q") ?? "");
  if (!query.ok) {
    if (query.reason === "too_short") return Response.json({ courses: [] });
    const error = query.reason === "too_long" ? "Otsing on liiga pikk (kuni 64 märki)." : "Otsingus on märk, mida ASIO ei toeta.";
    return Response.json({ error }, { status: 400 });
  }
  try {
    const courses = await searchCourses(query.key);
    return Response.json({ courses }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (error) {
    console.error("Course search failed", error);
    return Response.json({ error: "Ainete otsing ASIO-s ei õnnestunud. Proovi hiljem uuesti." }, { status: 502 });
  }
}
