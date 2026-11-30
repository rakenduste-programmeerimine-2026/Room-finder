import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// The team works in UTC only. Set it before Vitest starts its workers so they
// inherit it; this also works on Windows, where `TZ=UTC vitest` does not.
process.env.TZ = "UTC";

// Database tests build a PGlite (WASM Postgres) and replay every migration in
// `beforeAll`. Alongside the jsdom tests on a busy machine that start-up took
// over the default 10 s hook timeout (#46).
const DB_TESTS = ["tests/db/**/*.test.ts", "src/**/*.db.test.ts"];

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    env: { TZ: "UTC" },
    css: false,
    restoreMocks: true,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/lib/supabase/database.types.ts"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          setupFiles: ["./vitest.setup.ts"],
          include: ["src/**/*.test.{ts,tsx}", "tests/unit/**/*.test.{ts,tsx}"],
          exclude: [...configDefaults.exclude, ...DB_TESTS],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          environment: "node",
          include: DB_TESTS,
          // After the jsdom tests, with few workers: fastest that never timed out (#46).
          maxWorkers: 4,
          sequence: { groupOrder: 1 },
          hookTimeout: 30_000,
          testTimeout: 15_000,
        },
      },
    ],
  },
});
