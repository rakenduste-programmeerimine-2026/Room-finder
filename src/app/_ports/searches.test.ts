// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { SearchInput } from "./ports";
import { STUCK_AFTER_MS, STUCK_MESSAGE, createSearchesAdapter } from "./searches";

const ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";

/** Just enough of a Supabase client: an insert that returns an id, and one row to read. */
function fakeClient(row: Record<string, unknown> | null = null, insertErrors: ({ code: string; message: string } | null)[] = []) {
  const inserted: Record<string, unknown>[] = [];
  const client = {
    auth: {
      getClaims: async () => ({ data: { claims: { sub: "user-1" } } }),
      signInAnonymously: vi.fn(),
    },
    from: () => ({
      insert: (values: Record<string, unknown>) => {
        inserted.push(values);
        const error = insertErrors.shift() ?? null;
        return { select: () => ({ single: async () => (error ? { data: null, error } : { data: { id: ID }, error: null }) }) };
      },
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
    }),
  };
  return { client: client as never, inserted };
}

const input: SearchInput = {
  name: null,
  eventType: "koosolek",
  durationMinutes: 90,
  attendees: 10,
  roomCodes: ["DEMO-103", "DEMO-101"],
  roomGroupId: null,
  complexityWeights: { other: 0.5 },
  timeWindows: [],
  curricula: [
    {
      asioId: "DEMO-1",
      university: "TLÜ",
      building: "Demo maja",
      institute: "Demo instituut",
      degreeLevel: "Bakalaureuseõpe",
      programme: "Demo informaatika",
      courses: [{ code: "DEM6001.DT", name: "Demo aine" }],
    },
  ],
  curriculumGroupId: null,
  csvFilename: "ajad.csv",
};

describe("Searches adapter: start", () => {
  it("saves the search in the data model's form and asks the server to run it", async () => {
    const { client, inserted } = fakeClient();
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: ID }), { status: 202 }));
    expect(await createSearchesAdapter(() => client, { fetch }).start(input)).toBe(ID);
    expect(inserted).toEqual([
      {
        name: null,
        event_type: "koosolek",
        duration_minutes: 90,
        attendees: 10,
        room_items: [{ room_code: "DEMO-103" }, { room_code: "DEMO-101" }],
        source_room_group_id: null,
        complexity_weights: { other: 0.5 },
        time_windows: [],
        curricula: [
          {
            asio_id: "DEMO-1",
            university: "TLÜ",
            building: "Demo maja",
            institute: "Demo instituut",
            degree_level: "Bakalaureuseõpe",
            programme: "Demo informaatika",
            courses: [{ code: "DEM6001.DT", name: "Demo aine" }],
          },
        ],
        source_curriculum_group_id: null,
        csv_filename: "ajad.csv",
      },
    ]);
    expect(fetch).toHaveBeenCalledWith(`/api/searches/${ID}/run`, { method: "POST" });
  });

  it("saves the search without its source groups when a group no longer exists (found in the local end-to-end trial)", async () => {
    const fkError = { code: "23503", message: 'insert or update on table "searches" violates foreign key constraint "searches_source_room_group_fk"' };
    const { client, inserted } = fakeClient(null, [fkError]);
    const fetch = vi.fn(async () => new Response("{}", { status: 202 }));
    const groups = { ...input, roomGroupId: "11111111-1111-4111-8111-111111111111", curriculumGroupId: "22222222-2222-4222-8222-222222222222" };
    expect(await createSearchesAdapter(() => client, { fetch }).start(groups)).toBe(ID);
    expect(inserted.map((r) => [r.source_room_group_id, r.source_curriculum_group_id])).toEqual([
      ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
      [null, null],
    ]);
  });

  it("does not retry other database errors", async () => {
    const { client, inserted } = fakeClient(null, [{ code: "23514", message: "violates check constraint" }]);
    await expect(createSearchesAdapter(() => client, { fetch: vi.fn() }).start(input)).rejects.toThrow("Otsingu salvestamine ebaõnnestus");
    expect(inserted).toHaveLength(1);
  });

  it("saves no curricula as null (point 1.3 not used)", async () => {
    const { client, inserted } = fakeClient();
    const fetch = vi.fn(async () => new Response("{}", { status: 202 }));
    await createSearchesAdapter(() => client, { fetch }).start({ ...input, curricula: null });
    expect(inserted[0].curricula).toBeNull();
  });

  it("rejects with the server's Estonian message when it cannot run the search", async () => {
    const { client } = fakeClient();
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: "Otsing ei ole veel seadistatud. Proovi hiljem uuesti." }), { status: 503 }));
    await expect(createSearchesAdapter(() => client, { fetch }).start(input)).rejects.toThrow("Otsing ei ole veel seadistatud.");
  });

  it("rejects with a general message when the server's answer is not JSON", async () => {
    const { client } = fakeClient();
    const fetch = vi.fn(async () => new Response("Bad gateway", { status: 502 }));
    await expect(createSearchesAdapter(() => client, { fetch }).start(input)).rejects.toThrow("Otsingu käivitamine ebaõnnestus.");
  });
});

describe("Searches adapter: status", () => {
  const at = Date.parse("2026-11-29T10:00:00Z");
  const status = (row: Record<string, unknown> | null, now = at) => createSearchesAdapter(() => fakeClient(row).client, { now: () => now }).status(ID);

  it("returns a done search's result in the UI's terms", async () => {
    const result = {
      best: { room_code: "DEMO-101", start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:30:00Z", score: 0.5 },
      unsuitable_groups: [
        {
          curriculum: { asio_id: "DEMO-1", university: "TLÜ", building: "B", institute: "I", degree_level: "D", programme: "P" },
          course: { code: "DEM6001.DT", name: "Demo aine" },
          conflicts: [{ start: "2026-12-01T08:15:00Z", end: "2026-12-01T09:45:00Z" }],
        },
      ],
      warnings: ["next_semester"],
    };
    expect(await status({ status: "done", result, error: null, created_at: "2026-11-29T09:58:00Z", started_at: "2026-11-29T09:59:00Z" })).toEqual({
      status: "done",
      result: {
        best: { roomCode: "DEMO-101", start: "2026-12-01T08:00:00Z", end: "2026-12-01T09:30:00Z", score: 0.5 },
        unsuitableGroups: [
          {
            curriculum: { asioId: "DEMO-1", university: "TLÜ", building: "B", institute: "I", degreeLevel: "D", programme: "P" },
            course: { code: "DEM6001.DT", name: "Demo aine" },
            conflicts: [{ start: "2026-12-01T08:15:00Z", end: "2026-12-01T09:45:00Z" }],
          },
        ],
        warnings: ["next_semester"],
        checkedAt: null, // stored before #96, without checked_at
      },
    });
    const checked = { ...result, checked_at: "2026-11-29T10:01:00Z" };
    const done = await status({ status: "done", result: checked, error: null, created_at: "2026-11-29T09:58:00Z", started_at: "2026-11-29T09:59:00Z" });
    expect(done.status === "done" && done.result.checkedAt).toBe("2026-11-29T10:01:00Z");
  });

  it("returns a failed search's message", async () => {
    expect(await status({ status: "failed", result: null, error: "ASIO ei vasta praegu.", created_at: "2026-11-29T09:58:00Z", started_at: "2026-11-29T09:59:00Z" })).toEqual({
      status: "failed",
      error: "ASIO ei vasta praegu.",
    });
  });

  it.each([
    ["running", STUCK_AFTER_MS - 1, { status: "running" }],
    ["running", STUCK_AFTER_MS, { status: "failed", error: STUCK_MESSAGE }],
    ["pending", STUCK_AFTER_MS - 1, { status: "pending" }],
    ["pending", STUCK_AFTER_MS, { status: "failed", error: STUCK_MESSAGE }],
  ])("reports a %s search %i ms after its start as %o (the stuck rule)", async (state, age, expected) => {
    const start = new Date(at - age).toISOString();
    const row = state === "running"
      ? { status: state, result: null, error: null, created_at: "2026-11-29T09:00:00Z", started_at: start }
      : { status: state, result: null, error: null, created_at: start, started_at: null };
    expect(await status(row)).toEqual(expected);
  });

  it("is not restarted by a rename: it counts from started_at, not updated_at", async () => {
    const row = { status: "running", result: null, error: null, created_at: "2026-11-29T09:50:00Z", started_at: "2026-11-29T09:54:00Z", updated_at: "2026-11-29T09:59:59Z" };
    expect(await status(row)).toEqual({ status: "failed", error: STUCK_MESSAGE });
  });

  it("rejects for a search the user does not have", async () => {
    await expect(status(null)).rejects.toThrow(`Unknown search ${ID}`);
  });
});
