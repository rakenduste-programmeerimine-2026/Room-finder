import { describe, expect, it } from "vitest";
import type { StoredResult } from "./stored";
import type { SearchStore } from "./store";

/**
 * What the search run relies on from any SearchStore (#23). `make` gives a
 * store and a way to add a pending search and to read a search's state; the
 * real adapter runs it against local Supabase in tests/integration/.
 */
export function searchStoreContract(
  make: () => Promise<{
    store: SearchStore;
    addPending: () => Promise<string>;
    read: (id: string) => Promise<{ status: string; result?: unknown; error?: string | null }>;
  }>,
): void {
  const result: StoredResult = { best: null, unsuitable_groups: [], warnings: [], checked_at: null };

  describe("SearchStore contract", () => {
    it("claims a pending search once; a second claim is refused", async () => {
      const { store, addPending, read } = await make();
      const id = await addPending();
      expect(await store.claim(id)).toBe(true);
      expect(await store.claim(id)).toBe(false);
      expect((await read(id)).status).toBe("running");
    });

    it("finishes a running search with its result", async () => {
      const { store, addPending, read } = await make();
      const id = await addPending();
      await store.claim(id);
      await store.finish(id, result);
      expect(await read(id)).toMatchObject({ status: "done", result });
    });

    it("fails a running search with the user's message", async () => {
      const { store, addPending, read } = await make();
      const id = await addPending();
      await store.claim(id);
      await store.fail(id, "ASIO ei vasta praegu. Proovi mõne minuti pärast uuesti.");
      expect(await read(id)).toMatchObject({ status: "failed", error: "ASIO ei vasta praegu. Proovi mõne minuti pärast uuesti." });
    });

    it("does not finish a search that was never claimed, nor claim a finished one", async () => {
      const { store, addPending, read } = await make();
      const id = await addPending();
      await store.finish(id, result);
      expect((await read(id)).status).toBe("pending");
      await store.claim(id);
      await store.finish(id, result);
      expect(await store.claim(id)).toBe(false);
      expect((await read(id)).status).toBe("done");
    });

    it("refuses to claim a search that does not exist", async () => {
      const { store } = await make();
      expect(await store.claim("00000000-0000-4000-8000-000000000000")).toBe(false);
    });
  });
}
