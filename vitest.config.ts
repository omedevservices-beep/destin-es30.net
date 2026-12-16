import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/e2e/**"],
    globalSetup: ["./tests/global-setup.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 90_000,
    // Une seule base de test partagée : séquentiel
    fileParallelism: false,
    sequence: { concurrent: false },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
});
