// Port TS du runner de migrations (scripts/lib/migrate.mjs) pour Vitest.
// Reçoit un client pg UNIQUE (le harnais fournit un Client déjà connecté) :
// BEGIN/COMMIT s'exécutent donc bien sur la même connexion.
import fs from "node:fs";
import path from "node:path";

type DbLike = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
};

export function dossierMigrations(): string {
  const d = process.env.DESTINEES_MIGRATIONS_DIR ?? path.join(process.cwd(), "supabase", "migrations");
  if (!fs.existsSync(d)) throw new Error(`dossier de migrations introuvable : ${d}`);
  return d;
}

export async function migrer(pool: DbLike): Promise<string[]> {
  const dir = dossierMigrations();
  const fichiers = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  // Bootstrap compat Supabase (rôles + schéma auth) si absent
  const ns = (await pool.query(
    `SELECT count(*)::int AS n FROM pg_namespace WHERE nspname = 'auth'`,
  )).rows as Array<{ n: number }>;
  if (ns[0].n === 0) {
    const boot = fs.readFileSync(path.join(dossierRacine(), "supabase", "bootstrap-auth-local.sql"), "utf8");
    await pool.query(boot);
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version     text PRIMARY KEY,
      applique_le timestamptz NOT NULL DEFAULT now()
    );`);

  const appliquees = new Set(
    ((await pool.query(`SELECT version FROM schema_migrations`)).rows as Array<{ version: string }>).map(
      (r) => r.version,
    ),
  );

  const faites: string[] = [];
  for (const fichier of fichiers) {
    if (appliquees.has(fichier)) continue;
    const sql = fs.readFileSync(path.join(dir, fichier), "utf8");
    try {
      await pool.query("BEGIN");
      await pool.query(sql);
      await pool.query(`INSERT INTO schema_migrations (version) VALUES ($1)`, [fichier]);
      await pool.query("COMMIT");
    } catch (e) {
      await pool.query("ROLLBACK").catch(() => undefined);
      throw new Error(`échec de ${fichier} : ${(e as Error).message}`);
    }
    faites.push(fichier);
  }
  return faites;
}

function dossierRacine(): string {
  return process.cwd();
}
