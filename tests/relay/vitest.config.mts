import { defineConfig } from "vitest/config";

// The relay's tests need PHP, so `npm test` leaves them out; run them with `npm run test:relay` (#107).
export default defineConfig({
  test: {
    env: { TZ: "UTC" },
    environment: "node",
    include: ["tests/relay/**/*.test.ts"],
    testTimeout: 15_000,
  },
});
