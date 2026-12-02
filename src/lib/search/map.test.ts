// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AsioBooking } from "@/lib/asio/types";
import { curriculumClasses, roomBusy } from "./map";

const at = { start: "2026-11-09T08:15:00Z", end: "2026-11-09T09:45:00Z" };
const booking = (id: string, courses: string[]): AsioBooking => ({ id, ...at, courses });

describe("curriculumClasses", () => {
  // The mapper cases recorded in #23.
  it.each([
    ["no code, no chosen courses", [], null, [at]],
    ["no code, chosen courses (#23: keep them)", [], ["DEM6001.DT"], [at]],
    ["one chosen code", ["DEM6001.DT"], ["DEM6001.DT"], [{ ...at, course: "DEM6001.DT" }]],
    [
      "two chosen codes: a shared lecture, two classes with the same interval",
      ["DEM6001.DT", "DEM6002.DT"],
      ["DEM6001.DT", "DEM6002.DT"],
      [{ ...at, course: "DEM6001.DT" }, { ...at, course: "DEM6002.DT" }],
    ],
    ["one chosen and one unchosen code", ["DEM6001.DT", "DEM6009.DT"], ["DEM6001.DT"], [{ ...at, course: "DEM6001.DT" }]],
    ["only unchosen codes", ["DEM6009.DT"], ["DEM6001.DT"], []],
    ["exact equality: a code without its suffix is another code", ["DEM6001.DT"], ["DEM6001"], []],
    ["a code with a course but no chosen courses", ["DEM6001.DT"], null, [at]],
    ["an empty chosen list means the whole curriculum (data model 5.2)", ["DEM6009.DT"], [], [at]],
  ] as const)("%s", (_name, codes, chosen, expected) => {
    expect(curriculumClasses([booking("1", [...codes])], chosen === null ? null : [...chosen])).toEqual(expected);
  });

  it("counts a booking listed on two of the curriculum's groups once", () => {
    const shared = booking("7", ["DEM6001.DT"]);
    expect(curriculumClasses([shared, booking("8", []), shared], ["DEM6001.DT"])).toEqual([
      { ...at, course: "DEM6001.DT" },
      at,
    ]);
  });
});

describe("roomBusy", () => {
  it("keeps every booking's interval, with or without a course", () => {
    expect(roomBusy([booking("1", ["DEM6001.DT"]), booking("2", [])])).toEqual([at, at]);
  });
});
