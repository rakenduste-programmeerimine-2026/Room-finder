import { describe, expect, it } from "vitest";
import type { RoomSync } from "../ports";

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const instantOrNull = (value: unknown) => value === null || (typeof value === "string" && INSTANT.test(value));

/** What the UI relies on from any RoomSync adapter (#55). */
export function roomSyncContract(make: () => RoomSync): void {
  describe("RoomSync contract", () => {
    it("gives the state as UTC instants or null, or null when it cannot be read", async () => {
      const state = await make().state();
      if (state === null) return;
      expect(instantOrNull(state.lastSyncedAt)).toBe(true);
      expect(instantOrNull(state.nextRefreshAt)).toBe(true);
    });

    it("says whether a refresh ran, with UTC instants or null", async () => {
      const answer = await make().refresh();
      expect(typeof answer.refreshed).toBe("boolean");
      expect(instantOrNull(answer.lastSyncedAt)).toBe(true);
      expect(instantOrNull(answer.nextRefreshAt)).toBe(true);
      if (answer.refreshed) expect(answer.lastSyncedAt).not.toBeNull();
    });
  });
}
