import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const alias = {
  "@": fileURLToPath(new URL("./src", import.meta.url)),
  // `server-only` throws outside the Next.js server bundle; tests run in Node.
  "server-only": fileURLToPath(new URL("./tests/stubs/empty.ts", import.meta.url)),
};

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "emulator",
          environment: "node",
          include: ["tests/rules/**/*.test.ts", "tests/integration/**/*.test.ts"],
          setupFiles: ["tests/setup-emulator.ts"],
          // Tests share one emulator instance; run files sequentially.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 30_000,
          // Under simultaneous writes the Firestore emulator sometimes ends a
          // transaction with this message instead of the one the real service
          // sends and its client retries. Only this error earns another try.
          retry: { count: 2, condition: /Transaction is invalid or closed/ },
        },
      },
      {
        resolve: { alias },
        test: {
          name: "e2e",
          environment: "node",
          include: ["tests/e2e/**/*.test.ts"],
          setupFiles: ["tests/setup-emulator.ts"],
          globalSetup: ["tests/e2e/server.ts"],
          fileParallelism: false,
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
