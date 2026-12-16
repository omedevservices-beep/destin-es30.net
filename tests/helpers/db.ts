// =====================================================================
// DESTINÉES30.NET — harness de base de test
// Provisionne une base PostgreSQL éphémère EXACTEMENT comme Supabase :
//   · rôles anon / authenticated / service_role (BYPASSRLS)
//   · schéma auth + table auth.users + fonction auth.uid()
//     (lit la revendication JWT request.jwt.claim.sub)
//   · les migrations du dépôt, telles quelles
// Puis fournit withRole() pour exécuter n'importe quelle requête
// SOUS le rôle et les revendications voulues → la RLS s'applique
// réellement. C'est la preuve « visiteur ne lit pas les brouillons ».
// =====================================================================
import { Client, type ClientConfig } from "pg";
import { migrer } from "./migrer";
import { hashMdp } from "../../src/lib/server/auth";

export const PG_PORT = Number(process.env.TEST_PG_PORT ?? 5433);
export const PG_HOST = "127.0.0.1";
export const PG_USER = "postgres";

export type Role = "anon" | "authenticated" | "service_role";

export function baseConfig(database: string): ClientConfig {
  return { host: PG_HOST, port: PG_PORT, user: PG_USER, database };
}

/** Crée rôles + schéma auth (compat Supabase) puis applique les migrations. */
export async function provisionner(database: string): Promise<void> {
  const admin = new Client(baseConfig("postgres"));
  await admin.connect();
  // coupe les connexions résiduelles (dev server légué, requête en vol)
  await admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [database],
  );
  await admin.query(`DROP DATABASE IF EXISTS ${database}`);
  await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();

  const db = new Client(baseConfig(database));
  await db.connect();
  try {
    // Bootstrap compat Supabase + migrations du dépôt (même source que prod)
    await migrer(db);
  } finally {
    await db.end();
  }
}

/**
 * Exécute fn sous un rôle + revendications JWT (comme Supabase le ferait).
 * La transaction porte SET LOCAL ROLE + request.jwt.claim.sub → RLS active.
 */
export async function withRole<T>(
  database: string,
  role: Role,
  claims: { sub?: string | null; ip?: string },
  fn: (c: Client) => Promise<T>,
): Promise<T> {
  const c = new Client(baseConfig(database));
  await c.connect();
  try {
    await c.query("BEGIN");
    await c.query(`SET LOCAL ROLE ${role}`);
    await c.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [
      claims.sub ?? "",
    ]);
    if (claims.ip) {
      await c.query(`SELECT set_config('app.ip_hash', $1, true)`, [claims.ip]);
    }
    const resultat = await fn(c);
    await c.query("COMMIT");
    return resultat;
  } catch (e) {
    try {
      await c.query("ROLLBACK");
    } catch { /* déjà fermé */ }
    throw e;
  } finally {
    await c.end();
  }
}

/** Raccourci : requête simple sous un rôle. */
export async function q<T = Record<string, unknown>>(
  database: string,
  role: Role,
  claims: { sub?: string | null; ip?: string },
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withRole(database, role, claims, async (c) => {
    const r = await c.query(sql, params);
    return r.rows as T[];
  });
}

/** Requête SUPERUSER (fixtures et vérifications post-mortem, hors RLS). */
export async function superQ<T = Record<string, unknown>>(
  database: string,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const c = new Client(baseConfig(database));
  await c.connect();
  try {
    const r = await c.query(sql, params);
    return r.rows as T[];
  } finally {
    await c.end();
  }
}

/** Attend qu'une promesse échoue avec un message contenant `attendu`. */
export async function attendErreur(p: Promise<unknown>, attendu: string): Promise<string> {
  try {
    await p;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!msg.includes(attendu)) {
      throw new Error(`Erreur inattendue — attendu « ${attendu} », obtenu : ${msg}`);
    }
    return msg;
  }
  throw new Error(`Aucune erreur — « ${attendu} » était attendu.`);
}

// ---------------------------------------------------------------------
// Fixtures — comptes de test créés comme le ferait Supabase Auth
// ---------------------------------------------------------------------
export type Compte = { id: string; email: string };

export async function creerUtilisateur(
  database: string,
  opts: {
    email: string;
    nom: string;
    role?: string;
    actif?: boolean;
    banni?: boolean;
  },
): Promise<Compte> {
  const db = new Client(baseConfig(database));
  await db.connect();
  try {
    // Casting unique par base : un seul directeur général autorisé
    // (contrainte profiles_dg_unique) — on réutilise si le compte existe.
    const deja = await db.query(`SELECT id FROM profiles WHERE email = $1`, [opts.email]);
    if (deja.rows.length) {
      // (ré)assure le compte local de connexion — idempotent
      await db.query(
        `INSERT INTO comptes_locaux (id, email, mot_de_passe_hash)
         VALUES ($1, $2, $3)
         ON CONFLICT (id) DO NOTHING`,
        [deja.rows[0].id as string, opts.email, hashMdp("MotDePasse123")],
      );
      return { id: deja.rows[0].id as string, email: opts.email };
    }

    const u = await db.query(`INSERT INTO auth.users (email) VALUES ($1) RETURNING id`, [
      opts.email,
    ]);
    const id = u.rows[0].id as string;
    // Le trigger d'inscription (0019) crée un profil lecteur au moment
    // de l'INSERT auth.users : upsert vers le rôle/paramètres voulus.
    await db.query(
      `INSERT INTO profiles (id, email, nom_complet, role, actif, banni)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE
         SET email = EXCLUDED.email,
             nom_complet = EXCLUDED.nom_complet,
             role = EXCLUDED.role,
             actif = EXCLUDED.actif,
             banni = EXCLUDED.banni`,
      [id, opts.email, opts.nom, opts.role ?? "lecteur", opts.actif ?? true, opts.banni ?? false],
    );
    // Compte local (mot de passe par défaut des tests) → connexion réelle
    await db.query(
      `INSERT INTO comptes_locaux (id, email, mot_de_passe_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO NOTHING`,
      [id, opts.email, hashMdp("MotDePasse123")],
    );
    return { id, email: opts.email };
  } finally {
    await db.end();
  }
}

/** Insère un article de test (sans passer par la RLS : superuser). */
export async function creerArticle(
  database: string,
  opts: {
    slug: string;
    auteurId: string;
    rubriqueSlug?: string;
    statut?: string;
    titre?: string;
    chapo?: string;
    contenu?: unknown;
    publieLe?: Date | null;
  },
): Promise<string> {
  const db = new Client(baseConfig(database));
  await db.connect();
  try {
    const r = await db.query(
      `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut, publie_le)
       SELECT $1, $2, $3, $4::jsonb, r.id, $5, $6, $7
       FROM rubriques r WHERE r.slug = $8
       RETURNING id`,
      [
        opts.slug,
        opts.titre ?? "Titre de test",
        opts.chapo ?? "Chapô de test suffisamment long pour la contrainte.",
        JSON.stringify(opts.contenu ?? { type: "doc", content: [] }),
        opts.auteurId,
        opts.statut ?? "brouillon",
        // publie_le = marqueur « a été publié » : NULL sur un brouillon
        // (le verrou0012 s'appuie dessus), renseigné pour publie/retire.
        opts.publieLe !== undefined
          ? opts.publieLe
          : (opts.statut ?? "brouillon") === "brouillon"
            ? null
            : new Date(),
        opts.rubriqueSlug ?? "politique",
      ],
    );
    if (!r.rows[0]) throw new Error(`Rubrique introuvable: ${opts.rubriqueSlug ?? "politique"}`);
    return r.rows[0].id as string;
  } finally {
    await db.end();
  }
}
