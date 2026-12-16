// =====================================================================
// prep-e2e.mjs — préparation de la base E2E AVANT le démarrage de
// `next dev` (Playwright démarre le webServer AVANT le globalSetup :
// la base doit donc exister et être migrée dès la commande serveur).
//   1. coupe les connexions résiduelles + DROP ... WITH (FORCE)
//   2. CREATE DATABASE + bootstrap rôles/schéma auth
//   3. migrations du dépôt (scripts/migrate.mjs — même source que prod)
// Le cast de comptes de test est ajouté ensuite par tests/e2e/global-setup.ts.
// =====================================================================
import { Client } from "pg";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const HOST = process.env.PG_HOST ?? "127.0.0.1";
const PORT = process.env.PG_PORT ?? "5433";
const USER = process.env.PG_USER ?? "postgres";
const DB = process.env.E2E_DATABASE ?? "destinees30_e2e";
const URL = `postgresql://${USER}@${HOST}:${PORT}/`;

const admin = new Client({ host: HOST, port: Number(PORT), user: USER, database: "postgres" });
await admin.connect();
try {
  await admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [DB],
  );
  await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${DB}`);
} finally {
  await admin.end();
}

const db = new Client({ host: HOST, port: Number(PORT), user: USER, database: DB });
await db.connect();
try {
  const bootstrap = readFileSync(join(process.cwd(), "supabase", "bootstrap-auth-local.sql"), "utf8");
  await db.query(bootstrap);
} finally {
  await db.end();
}

execFileSync("node", [join(process.cwd(), "scripts", "migrate.mjs")], {
  env: { ...process.env, DATABASE_URL: `${URL}${DB}` },
  stdio: "inherit",
});

console.log(`[prep-e2e] ${DB} prête.`);
