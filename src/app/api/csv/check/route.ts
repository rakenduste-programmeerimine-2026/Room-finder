/**
 * POST /api/csv/check (#31, UI-8): checks an uploaded CSV file of candidate
 * times and answers with its `csv` period or its row errors. Nothing is saved:
 * the browser sends the period with the search (#23).
 *
 * #31 Decisions: "Route Handler (Recommended)"; it needs the browser's
 * anonymous session, so it is not an open endpoint. The body is multipart form
 * data with one field `file`, at most 1 MB (the UI's limit, `MAX_CSV_BYTES`).
 */
import { decodeCsv, parseTimeWindowsCsv } from "@/lib/csv/time-windows-csv";
import { createClient } from "@/lib/supabase/server";

const MAX_CSV_BYTES = 1_048_576;
/** Room for the multipart boundary and headers around the file. */
const MAX_BODY_BYTES = MAX_CSV_BYTES + 65_536;

const answer = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request): Promise<Response> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return answer(401, "Seanss puudub. Laadi leht uuesti.");

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return answer(413, "CSV-fail on suurem kui 1 MB.");
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return answer(400, "Päringus pole CSV-faili.");
  }
  const files = form.getAll("file");
  const file = files[0];
  if (files.length !== 1 || !(file instanceof File)) return answer(400, "Päringus pole CSV-faili.");
  if (file.size > MAX_CSV_BYTES) return answer(413, "CSV-fail on suurem kui 1 MB.");

  const text = decodeCsv(new Uint8Array(await file.arrayBuffer()));
  return Response.json(parseTimeWindowsCsv(text));
}
