import { describe, expect, it } from "vitest";
import { curriculumOf, withCourses } from "@/app/_lib/curricula";
import { buildTimeWindows } from "@/app/_lib/time/time-windows";
import { csvFilesContract } from "./contracts/csv-files.contract";
import { curriculaContract } from "./contracts/curricula.contract";
import { curriculumGroupsContract } from "./contracts/curriculum-groups.contract";
import { eventTypesContract } from "./contracts/event-types.contract";
import { roomGroupsContract } from "./contracts/room-groups.contract";
import { roomsContract } from "./contracts/rooms.contract";
import { roomSyncContract } from "./contracts/room-sync.contract";
import { searchLimitsContract } from "./contracts/search-limits.contract";
import { searchesContract } from "./contracts/searches.contract";
import { semesterContract } from "./contracts/semester.contract";
import { createStubBackend } from "./stubs";

semesterContract(() => createStubBackend().semester);
roomsContract(() => createStubBackend().rooms);
searchLimitsContract(() => createStubBackend().searchLimits);
roomSyncContract(() => createStubBackend().roomSync);
roomGroupsContract(() => createStubBackend().roomGroups);
eventTypesContract(() => createStubBackend().eventTypes);
searchesContract(() => createStubBackend().searches, { pause: 0 });
curriculaContract(() => createStubBackend().curricula);
curriculumGroupsContract(() => createStubBackend().curriculumGroups);
csvFilesContract(() => createStubBackend().csvFiles);

describe("stub backend", () => {
  it("searches the made-up courses across spaces and letters such as 's' (PLACEHOLDER #48)", async () => {
    const { curricula } = createStubBackend();
    expect((await curricula.searchCourses("  Demo   STATISTIKA ")).map((c) => c.name)).toEqual(["Demo statistika"]);
    expect(await curricula.searchCourses("zz")).toEqual([]);
  });

  it("refreshes the room list once, then refuses until the next day (PLACEHOLDER #94)", async () => {
    const { roomSync } = createStubBackend();
    expect(await roomSync.state()).toEqual({ lastSyncedAt: "2026-11-30T06:00:00Z", nextRefreshAt: null });
    const first = await roomSync.refresh();
    expect(first.refreshed).toBe(true);
    const second = await roomSync.refresh();
    expect(second).toEqual({ ...first, refreshed: false });
    expect(Date.parse(second.nextRefreshAt!) - Date.parse(second.lastSyncedAt!)).toBe(24 * 60 * 60 * 1000);
  });

  it("hands out copies, so the caller cannot change the store", async () => {
    const { rooms, roomGroups } = createStubBackend();
    (await rooms.list())[0].aliases.push("muudetud");
    expect((await rooms.list())[0].aliases).not.toContain("muudetud");

    const saved = await roomGroups.create("Aulad", ["DEMO-301"]);
    if (saved.ok) saved.group.roomCodes.push("DEMO-101");
    expect((await roomGroups.list())[0].roomCodes).toEqual(["DEMO-301"]);
  });

  it("knows the seeded event types", async () => {
    expect((await createStubBackend().eventTypes.popular()).map((t) => t.eventType)).toEqual([
      "kaitsmine",
      "koosolek",
      "loeng",
      "seminar",
      "töötuba",
    ]);
  });

  it("answers a search with made-up data: running first, then the first big enough room at the first range", async () => {
    const { searches } = createStubBackend();
    const built = buildTimeWindows([{ date: "2027-02-01", ranges: [{ start: "10:00", end: "12:00" }] }], 60);
    if (!built.ok) throw new Error();
    const id = await searches.start({
      name: null,
      eventType: "koosolek",
      durationMinutes: 60,
      attendees: 20,
      roomCodes: ["DEMO-103", "DEMO-401", "DEMO-101"],
      roomGroupId: null,
      complexityWeights: { other: 0.5 },
      timeWindows: built.windows,
      curricula: null,
      curriculumGroupId: null,
      csvFilename: null,
    });

    expect(await searches.status(id)).toEqual({ status: "running" });
    expect(await searches.status(id)).toEqual({
      status: "done",
      result: {
        best: { roomCode: "DEMO-401", start: "2027-02-01T08:00:00Z", end: "2027-02-01T09:00:00Z", score: 0.5 },
        unsuitableGroups: [],
        warnings: ["next_semester"],
        checkedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/),
      },
    });
  });

  it.each([
    ["no range", ["2027-01-29", "2027-01-30"], []],
    ["a later range", ["2027-01-29", "2027-02-01"], ["next_semester"]],
  ])("warns about the next semester only when %s ends after the warning date, as the search does (#83)", async (_, dates, warnings) => {
    const { searches } = createStubBackend();
    const built = buildTimeWindows(dates.map((date) => ({ date, ranges: [{ start: "10:00", end: "12:00" }] })), 60);
    if (!built.ok) throw new Error();
    const id = await searches.start({
      name: null, eventType: "koosolek", durationMinutes: 60, attendees: null, roomCodes: ["DEMO-401"], roomGroupId: null,
      complexityWeights: {}, timeWindows: built.windows, curricula: null, curriculumGroupId: null, csvFilename: null,
    });
    await searches.status(id);
    const done = await searches.status(id);
    expect(done.status === "done" && done.result.warnings).toEqual(warnings);
  });

  it("makes up a class of the last chosen curriculum that starts 15 minutes after the best time", async () => {
    const { curricula, searches } = createStubBackend();
    const [first, second] = await curricula.list();
    const built = buildTimeWindows([{ date: "2026-12-01", ranges: [{ start: "10:00", end: "12:00" }] }], 60);
    if (!built.ok) throw new Error();
    const chosen = [curriculumOf(first), withCourses(curriculumOf(second), [second.courses[0]])];
    const id = await searches.start({
      name: null,
      eventType: "koosolek",
      durationMinutes: 60,
      attendees: null,
      roomCodes: ["DEMO-101"],
      roomGroupId: null,
      complexityWeights: {},
      timeWindows: built.windows,
      curricula: chosen,
      curriculumGroupId: null,
      csvFilename: null,
    });
    await searches.status(id);

    expect(await searches.status(id)).toMatchObject({
      result: {
        unsuitableGroups: [
          {
            curriculum: chosen[1],
            course: second.courses[0],
            conflicts: [{ start: "2026-12-01T08:15:00Z", end: "2026-12-01T09:15:00Z" }],
          },
        ],
      },
    });
  });

  it("keeps room and curriculum groups apart", async () => {
    const { roomGroups, curricula, curriculumGroups } = createStubBackend();
    await roomGroups.create("Aulad", ["DEMO-301"]);

    expect(await curriculumGroups.list()).toEqual([]);
    expect((await curriculumGroups.create("Aulad", [curriculumOf((await curricula.list())[0])])).ok).toBe(true);
  });

  it("makes up a CSV answer without reading the file: row errors for a name with \"viga\", else two days", async () => {
    const { csvFiles } = createStubBackend();
    const answer = await csvFiles.check(new File(["anything"], "Ajad.CSV"));
    if (!answer.ok) throw new Error("expected an accepted file");

    expect(answer.rows).toBe(3);
    expect(answer.timeWindows.flatMap((p) => p.days)).toHaveLength(2);
    expect(await csvFiles.check(new File([""], "ajad-VIGA.csv"))).toMatchObject({ ok: false, errors: [{ row: 4 }, { row: 9 }] });
  });
});
