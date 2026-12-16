import { defineConfig } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "off",
    video: "off",
  },
  webServer: {
    command: `node scripts/prep-e2e.mjs && npx next dev -p ${PORT} -H 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATABASE_URL: "postgresql://postgres@127.0.0.1:5433/destinees30_e2e",
      SUPABASE_JWT_SECRET: "test-secret-e2e-0123456789abcdef0123456789abcdef",
      REVALIDATE_SECRET: "reval-secret-e2e",
      PUSH_SEND_MODE: "mock",
      CRON_SECRET: "cron-secret-e2e",
      BACKUP_DIR: "backups-e2e",
      NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3100",
    },
  },
});
