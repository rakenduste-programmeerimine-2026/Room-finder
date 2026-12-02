// @vitest-environment node
import { createMemorySearchStore } from "./store";
import { searchStoreContract } from "./store.contract";

// The in-memory store meets the same contract as the Supabase one (tests/integration/ once the server key exists).
searchStoreContract(async () => {
  const store = createMemorySearchStore();
  return {
    store,
    addPending: async () => {
      const id = crypto.randomUUID();
      store.add(id);
      return id;
    },
    read: async (id) => store.get(id) ?? { status: "missing" },
  };
});
