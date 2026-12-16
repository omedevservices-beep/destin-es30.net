// =====================================================================
// DESTINÉES30.NET — accès PostgreSQL côté serveur.
// Modèle identique aux tests : chaque requête API s'exécute sous le
// rôle PostgreSQL (anon / authenticated) + les revendications JWT, si
// bien que la RLS de la base fait foi — aucune règle métier n'est
// dupliquée dans les routes.
// =====================================================================
import fs from "node:fs";
import path from "node:path";
import { Pool, type PoolClient } from "pg";

let pool: Pool | null = null;

/** sslmode=verify-full exige l'autorité racine de Supabase, inconnue de
 *  Node : on pointe vers certs/prod-ca-2021.crt s'il est présent. */
function avecCertificatSupabase(url: string): string {
  const ca = path.join(process.cwd(), "certs", "prod-ca-2021.crt");
  if (/sslmode=verify-(full|ca)/.test(url) && !/sslrootcert=/.test(url) && fs.existsSync(ca)) {
    return `${url}&sslrootcert=${encodeURIComponent(ca)}`;
  }
  return url;
}

export function getPool(): Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("DATABASE_URL manquant — voir .env.example");
    }
    pool = new Pool({ connectionString: avecCertificatSupabase(url), max: 10 });
  }
  return pool;
}

/** Revendications d'une requête (JWT Supabase vérifié, ou visiteur). */
export type Revendications = {
  /** role PostgreSQL : anon (visiteur), authenticated (connecté) ou
   *  service_role (serveur uniquement : cron/purge push) */
  role: "anon" | "authenticated" | "service_role";
  /** auth.uid() — absent pour un visiteur */
  sub?: string;
  /** empreinte IP pour les quotas (optionnel) */
  ip?: string;
};

/**
 * Exécute fn dans une transaction portant SET LOCAL ROLE + les
 * revendications JWT → la RLS s'applique exactement comme en prod.
 */
export async function avecRole<T>(
  rev: Revendications,
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL ROLE ${rev.role}`);
    await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [rev.sub ?? ""]);
    if (rev.ip) {
      await client.query(`SELECT set_config('app.ip_hash', $1, true)`, [rev.ip]);
    }
    const resultat = await fn(client);
    await client.query("COMMIT");
    return resultat;
  } catch (e) {
    try {
      await client.query("ROLLBACK");
    } catch { /* déjà terminé */ }
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Exécute fn sous le rôle de connexion du serveur, le temps d'un appel,
 * puis rétablit le rôle de la requête. Réservé aux fonctions
 * d'infrastructure retirées au public (consommer_quota — 0024,
 * incrementer_vue — 0026) : ni anon ni authenticated ne peuvent les
 * appeler directement par l'API REST de Supabase.
 */
export async function avecDroitsServeur<T>(c: PoolClient, fn: () => Promise<T>): Promise<T> {
  // Rôle courant de la transaction (anon / authenticated / service_role)
  const avant = (await c.query<{ r: string }>("SELECT current_user AS r")).rows[0].r;
  await c.query("RESET ROLE"); // rôle de connexion du serveur
  // En cas d'erreur, on laisse remonter l'erreur d'origine : la transaction
  // est alors annulée par avecRole (un SET ROLE sur une transaction en échec
  // masquerait la vraie cause sous « current transaction is aborted »).
  const resultat = await fn();
  // Rétablit le rôle de la requête (liste fermée : jamais une valeur externe)
  if (avant === "anon" || avant === "authenticated" || avant === "service_role") {
    await c.query(`SET LOCAL ROLE ${avant}`);
  }
  return resultat;
}

/** Raccourci visiteur (anon). */
export function anon<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  return avecRole({ role: "anon" }, fn);
}
