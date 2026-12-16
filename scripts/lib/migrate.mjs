// =====================================================================
// DESTINÉES30.NET — application des migrations versionnées
// Utilisable par : scripts/migrate.mjs (CLI) et le harness de test.
// =====================================================================
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DOSSIER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../supabase/migrations",
);
const BOOTSTRAP = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../supabase/bootstrap-auth-local.sql",
);

/** Bootstrap « compat Supabase » (rôles + schéma auth) si absent. */
async function bootstrapAuth(run, client) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM pg_namespace WHERE nspname = 'auth'`,
  );
  if (rows[0].n === 0) {
    await run(fs.readFileSync(BOOTSTRAP, "utf8"));
  }
}

/**
 * Applique les migrations absentes dans l'ordre lexicographique.
 * @param {import('pg').PoolClient} client client pg déjà connecté
 * @param {(sql: string) => Promise<void>} run exécuteur de SQL
 */
export async function migrer(client, run) {
  await bootstrapAuth(run, client);
  await run(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    applique_le timestamptz NOT NULL DEFAULT now()
  )`);

  const fichiers = fs
    .readdirSync(DOSSIER)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const { rows } = await client.query("SELECT version FROM schema_migrations");
  const deja = new Set(rows.map((r) => r.version));
  const appliquees = [];

  for (const fichier of fichiers) {
    if (deja.has(fichier)) continue;
    const sql = fs.readFileSync(path.join(DOSSIER, fichier), "utf8");
    await run(sql);
    await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [fichier]);
    appliquees.push(fichier);
  }
  return appliquees;
}
