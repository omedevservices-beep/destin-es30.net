// =====================================================================
// E2E — « restauration testée » (critère DoD) :
//   dump (scripts/backup.sh) → base cible → DESTRUCTION (DROP SCHEMA)
//   → restauration (scripts/restore.sh) → assertions identiques.
// Mêmes scripts que la prod, exécutés pour de vrai.
// =====================================================================
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

const URL_PG = "postgres://postgres@127.0.0.1:5433/";
const SRC = "destinees30_e2e"; // base E2E déjà provisionnée par le global setup
const DST = "destinees30_e2e_restore";

function psql(sql: string, base = "postgres"): string {
  return execFileSync("psql", [`${URL_PG}${base}`, "-v", "ON_ERROR_STOP=1", "-c", sql], {
    encoding: "utf8",
  });
}

async function comptes(base: string): Promise<Record<string, number>> {
  const c = new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: base });
  await c.connect();
  try {
    const [rub, set, pol, tab, ver, users, locaux] = await Promise.all([
      c.query<{ n: string }>(`SELECT count(*)::text AS n FROM rubriques`),
      c.query<{ n: string }>(`SELECT count(*)::text AS n FROM settings`),
      c.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM pg_policies WHERE schemaname = 'public'`,
      ),
      c.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM information_schema.tables
          WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
      ),
      c.query<{ n: string }>(`SELECT count(*)::text AS n FROM schema_migrations`),
      c.query<{ n: string }>(`SELECT count(*)::text AS n FROM auth.users`),
      c.query<{ n: string }>(`SELECT count(*)::text AS n FROM comptes_locaux`),
    ]);
    return {
      rubriques: Number(rub.rows[0].n),
      settings: Number(set.rows[0].n),
      politiques: Number(pol.rows[0].n),
      tables: Number(tab.rows[0].n),
      versions: Number(ver.rows[0].n),
      // comptes d'authentification : doivent survivre à la restauration
      // (schéma auth inclus dans le dump — cf. scripts/backup.sh)
      utilisateurs: Number(users.rows[0].n),
      comptesLocaux: Number(locaux.rows[0].n),
    };
  } finally {
    await c.end();
  }
}

const EMAIL_COMPTE = "restauration@test.local";

test("sauvegarde → destruction → restauration : base ET médias reviennent identiques", async () => {
  test.setTimeout(180_000);
  const dossier = mkdtempSync(join(tmpdir(), "destinees30-e2e-backup-"));
  const medias = mkdtempSync(join(tmpdir(), "destinees30-e2e-medias-"));

  try {
    //0. un média de test (le bucket local « media » de la prod)
    const fichierMedia = join(medias, "articles", "visuel-test.txt");
    mkdirSync(join(medias, "articles"), { recursive: true });
    writeFileSync(fichierMedia, "contenu du visuel de test");

    //1. cible neuve
    psql(`DROP DATABASE IF EXISTS ${DST} WITH (FORCE)`);
    psql(`CREATE DATABASE ${DST}`);

    //1 bis. un COMPTE d'authentification réel dans la source :
    //   auth.users (schéma auth) + profil + comptes_locaux (public).
    psql(
      `INSERT INTO auth.users (email) VALUES ('${EMAIL_COMPTE}');
       INSERT INTO profiles (id, email, nom_complet, role)
         SELECT id, '${EMAIL_COMPTE}', 'Compte restauration', 'lecteur'
           FROM auth.users WHERE email = '${EMAIL_COMPTE}'
       ON CONFLICT (id) DO UPDATE SET nom_complet = EXCLUDED.nom_complet;
       INSERT INTO comptes_locaux (id, email, mot_de_passe_hash)
         SELECT id, '${EMAIL_COMPTE}', 'hash-de-test'
           FROM auth.users WHERE email = '${EMAIL_COMPTE}';`,
      SRC,
    );

    //2. sauvegarde (script réel) : base + médias
    const sortie = execFileSync("bash", [join(process.cwd(), "scripts/backup.sh")], {
      encoding: "utf8",
      env: {
        ...process.env,
        DATABASE_URL: `${URL_PG}${SRC}`,
        BACKUP_DIR: dossier,
        MEDIA_LOCAL_DIR: medias,
      },
    });
    const dump = sortie.trim().split("\n").at(-1) ?? "";
    expect(existsSync(dump)).toBe(true);

    // le média a bien été répliqué à côté du dump
    const stamp = basename(dump, ".dump").replace(/^destinees30-/, "");
    const mediaDump = join(dossier, `media-${stamp}`, "articles", "visuel-test.txt");
    expect(existsSync(mediaDump)).toBe(true);

    //3. restauration initiale + assertions
    execFileSync("bash", [join(process.cwd(), "scripts/restore.sh"), dump, `${URL_PG}${DST}`], {
      encoding: "utf8",
    });
    const avant = await comptes(DST);
    expect(avant.rubriques).toBe(36); // 35 actives + « Droits humains » masquée
    expect(avant.settings).toBe(14);
    expect(avant.politiques).toBeGreaterThanOrEqual(48);
    expect(avant.versions).toBeGreaterThanOrEqual(11);

    // le compte d'authentification a suivi le dump (schémas public + auth)
    expect(avant.utilisateurs).toBeGreaterThanOrEqual(1);
    expect(avant.comptesLocaux).toBeGreaterThanOrEqual(1);
    const compteAvant = await psql(
      `SELECT count(*) FROM comptes_locaux WHERE email = '${EMAIL_COMPTE}'`,
      DST,
    );
    expect(compteAvant).toContain("1");

    //4. DESTRUCTION totale du schéma
    psql(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`, DST);
    const detruit = await comptes(DST).catch(() => ({ rubriques: -1 }));
    expect(detruit.rubriques).toBe(-1); // plus rien : la base est détruite

    //5. restauration depuis le MÊME dump → identique
    execFileSync("bash", [join(process.cwd(), "scripts/restore.sh"), dump, `${URL_PG}${DST}`], {
      encoding: "utf8",
    });
    const apres = await comptes(DST);
    expect(apres).toEqual(avant);

    // après destruction + restauration : le compte est TOUJOURS là
    // (auth.users intact hors schéma public + comptes_locaux restauré)
    const compteApres = await psql(
      `SELECT count(*) FROM comptes_locaux WHERE email = '${EMAIL_COMPTE}'`,
      DST,
    );
    expect(compteApres).toContain("1");
    const usersApres = await psql(
      `SELECT count(*) FROM auth.users WHERE email = '${EMAIL_COMPTE}'`,
      DST,
    );
    expect(usersApres).toContain("1");

    const rub = new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: DST });
    await rub.connect();
    const slugs = (await rub.query<{ slug: string }>(`SELECT slug FROM rubriques`)).rows.map(
      (r) => r.slug,
    );
    await rub.end();
    expect(slugs).toHaveLength(14);
    expect(slugs).toContain("politique");

    //6. MÉDIAS : destruction du stockage local puis restauration
    rmSync(medias, { recursive: true, force: true });
    expect(existsSync(fichierMedia)).toBe(false);

    execFileSync("bash", [join(process.cwd(), "scripts/restore.sh"), dump, `${URL_PG}${DST}`], {
      encoding: "utf8",
      env: { ...process.env, MEDIA_LOCAL_DIR: medias },
    });
    expect(existsSync(fichierMedia)).toBe(true);
    expect(readFileSync(fichierMedia, "utf8")).toBe("contenu du visuel de test");
  } finally {
    try {
      psql(
        `DELETE FROM comptes_locaux WHERE email = '${EMAIL_COMPTE}';
         DELETE FROM profiles WHERE email = '${EMAIL_COMPTE}';
         DELETE FROM auth.users WHERE email = '${EMAIL_COMPTE}';`,
        SRC,
      );
    } catch { /* source déjà purgée */ }
    try {
      psql(`DROP DATABASE IF EXISTS ${DST} WITH (FORCE)`);
    } catch { /* déjà purgé */ }
    rmSync(dossier, { recursive: true, force: true });
    rmSync(medias, { recursive: true, force: true });
  }
});

// =====================================================================
// REVUE v2 — point1 : les PRIVILÈGES (GRANT/REVOKE) doivent survivre à
// la restauration. `pg_dump --no-privileges` les supprimait : anon
// perdait SELECT sur public.articles et pouvait exécuter39 fonctions
// SECURITY DEFINER au lieu de15. On relève les droits effectifs sur la
// source AVANT le backup puis on les re-compare sur une cible neuve
// APRÈS restauration — dont un schéma `storage` simulé (les comptes
// auth sont déjà couverts par le test ci-dessus).
// =====================================================================
async function privileges(base: string): Promise<{
  sdAnon: string[];
  sdAuth: string[];
  articles: boolean;
  storage: boolean;
}> {
  const c = new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: base });
  await c.connect();
  try {
    const sd = async (role: string) =>
      (
        await c.query<{ f: string }>(
          `SELECT p.oid::regprocedure::text AS f
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.prosecdef
              AND has_function_privilege($1, p.oid, 'EXECUTE')
            ORDER BY f`,
          [role],
        )
      ).rows.map((r) => r.f);
    const [sdAnon, sdAuth, art, sto] = await Promise.all([
      sd("anon"),
      sd("authenticated"),
      c.query<{ b: boolean }>(`SELECT has_table_privilege('anon','public.articles','SELECT') AS b`),
      c.query<{ b: boolean }>(
        `SELECT CASE WHEN to_regclass('storage.objects') IS NULL THEN false
                     ELSE has_table_privilege('anon','storage.objects','SELECT') END AS b`,
      ),
    ]);
    return {
      sdAnon,
      sdAuth,
      articles: art.rows[0].b,
      storage: sto.rows[0].b,
    };
  } finally {
    await c.end();
  }
}

test("revue v2 point1 : GRANT/REVOKE conservés après restauration", async () => {
  test.setTimeout(180_000);
  const dossier = mkdtempSync(join(tmpdir(), "destinees30-e2e-priv-"));
  try {
    // Schéma storage simulé dans la source (comptes auth : test ci-dessus).
    psql(
      `CREATE SCHEMA IF NOT EXISTS storage;
       DROP TABLE IF EXISTS storage.objects;
       CREATE TABLE storage.objects (bucket_id text, name text, owner uuid);
       GRANT ALL ON SCHEMA storage TO anon, authenticated, service_role;
       GRANT SELECT, INSERT ON storage.objects TO anon, authenticated, service_role;`,
      SRC,
    );

    const avant = await privileges(SRC);
    // État sain attendu sur la source avant le dump.
    expect(avant.articles).toBe(true);
    expect(avant.storage).toBe(true);

    const sortie = execFileSync("bash", [join(process.cwd(), "scripts", "backup.sh")], {
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: `${URL_PG}${SRC}`, BACKUP_DIR: dossier },
    });
    const dump = sortie.trim().split("\n").at(-1) ?? "";

    // Cible neuve (aucun rôle, aucun droit) comme après incident.
    psql(`DROP DATABASE IF EXISTS ${DST} WITH (FORCE)`);
    psql(`CREATE DATABASE ${DST}`);

    execFileSync("bash", [join(process.cwd(), "scripts", "restore.sh"), dump, `${URL_PG}${DST}`], {
      encoding: "utf8",
    });

    const apres = await privileges(DST);
    expect(apres).toEqual(avant); // identique à la source, droits compris
    expect(apres.articles).toBe(true); // anon lit toujours public.articles
    expect(apres.storage).toBe(true); // schéma storage + droits présents
    expect(apres.sdAnon).not.toContain("supprimer_article(uuid)"); // REVOKE survit
    expect(apres.sdAnon.length).toBe(avant.sdAnon.length); // pas de dérive15→39
    expect(apres.sdAuth.length).toBe(avant.sdAuth.length);
  } finally {
    try {
      psql(`DROP DATABASE IF EXISTS ${DST} WITH (FORCE)`);
    } catch { /* déjà purgé */ }
    try {
      psql(`DROP SCHEMA IF EXISTS storage CASCADE;`, SRC);
    } catch { /* source déjà purgée */ }
    rmSync(dossier, { recursive: true, force: true });
  }
});
