// Provisionne UNE base de test pour toute la suite Vitest.
import { provisionner } from "./helpers/db";

export const DB = "destinees30_test";

export default async function globalSetup(): Promise<void> {
  await provisionner(DB);
}
