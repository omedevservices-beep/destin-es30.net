// =====================================================================
// REVUE v2 — point8 : droits d'EXÉCUTION de toutes les fonctions
// SECURITY DEFINER du schéma public.
//   · anon        : liste EXACTE attendue (invariants de la sécurité)
//   · authenticated : liste EXACTE attendue — SANS
//     remettre_en_file_envois() (révoqué : ne doit être appelé que par
//     service_role, via le serveur Node et l'Edge Function)
// Toute dérive (ajout ou retrait) fait échouer le test.
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";

const DB = "destinees30_test";

/** Fonctions SECURITY DEFINER de public exécutables par un rôle. */
async function executables(role: string): Promise<string[]> {
  const c = new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: DB });
  await c.connect();
  try {
    const r = await c.query<{ f: string }>(
      `SELECT p.oid::regprocedure::text AS f
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prosecdef
          AND has_function_privilege($1, p.oid, 'EXECUTE')
        ORDER BY f`,
      [role],
    );
    return r.rows.map((x) => x.f);
  } finally {
    await c.end();
  }
}

// Liste figée — révisée par migration0017 (revue v2, point8), puis 0024 :
// consommer_quota n'est plus exécutable par anon/authenticated (serveur seul).
const ANON_ATTENDU = [
  "confirmer_newsletter(text)",
  "desabonner_newsletter(text)",
  "desabonner_push(text)",
  "enregistrer_abonnement(text,text,text,text[],boolean,text)",
  "est_directeur()",
  "est_direction()",
  "est_moderateur()",
  "est_redaction()",
  "journaliser_clic(uuid,uuid)",
  "mon_role()",
  // publier_programmes() RETIRÉ (revue point8) : réservée service_role.
  "rechercher_articles(text,integer,timestamp with time zone,uuid)",
  "statut_commentaire_a_insertion()",
];

const AUTHENTICATED_ATTENDU = [
  "accepter_invitation(text)",
  "bannir_auteur(uuid,text)",
  "changer_role_utilisateur(uuid,text)",
  "confirmer_newsletter(text)",
  "debannir_utilisateur(uuid,text)",
  "deposer_commentaire(uuid,text,uuid,text)",
  "desabonner_newsletter(text)",
  "desabonner_push(text)",
  "desactiver_utilisateur(uuid,text)",
  "enregistrer_abonnement(text,text,text,text[],boolean,text)",
  "est_directeur()",
  "est_direction()",
  "est_moderateur()",
  "est_redaction()",
  "inviter_utilisateur(text,text,text)",
  "journaliser_clic(uuid,uuid)",
  "moderer_commentaire(uuid,text,text)",
  "modifier_commentaire(uuid,text)", // 0027 : rôle direction vérifié dans la fonction
  "mon_role()",
  "noter_connexion()",
  "programmer_article(uuid,timestamp with time zone)",
  "publier_article(uuid)",
  // publier_programmes() RETIRÉ (revue point8) : réservée service_role.
  "reactiver_utilisateur(uuid)",
  "rechercher_articles(text,integer,timestamp with time zone,uuid)",
  "rectifier_article(uuid,text,text,text,jsonb)",
  "renvoyer_en_brouillon(uuid,text)",
  "retirer_article(uuid,text)",
  "signaler_commentaire(uuid,text)",
  "supprimer_commentaire(uuid,text)", // 0027 : rôle direction vérifié dans la fonction
  "soumettre_en_relecture(uuid)",
  "stats_tableau_bord()",
  "statut_commentaire_a_insertion()",
  "supprimer_article(uuid)",
  // REMIS : remettre_en_file_envois() — révoqué par0017.
].sort();

describe("Droits des fonctions SECURITY DEFINER (revue v2, point8)", () => {
  let anon: string[];
  let auth: string[];

  beforeAll(async () => {
    anon = await executables("anon");
    auth = await executables("authenticated");
  });

  it("anon n'exécute que la liste blanche (14)", () => {
    expect(anon).toEqual([...ANON_ATTENDU].sort());
    expect(anon).not.toContain("supprimer_article(uuid)");
    expect(anon).not.toContain("remettre_en_file_envois()");
  });

  it("authenticated n'exécute PAS remettre_en_file_envois()", () => {
    expect(auth).not.toContain("remettre_en_file_envois()");
  });

  it("authenticated n'exécute que la liste blanche (33)", () => {
    expect(auth).toEqual(AUTHENTICATED_ATTENDU);
  });

  it("aucune fonction SECURITY DEFINER exécutable via PUBLIC", async () => {
    const c = new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: DB });
    await c.connect();
    try {
      const r = await c.query<{ f: string }>(
        `SELECT p.oid::regprocedure::text AS f
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.prosecdef
            AND p.proacl::text ~ '(^|[,{])=X'
          ORDER BY f`,
      );
      expect(r.rows.map((x) => x.f)).toEqual([]);
    } finally {
      await c.end();
    }
  });

  it("revue complète : tout SD est classé (exécutable par un rôle applicatif ou service seul)", async () => {
    const c = new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: DB });
    await c.connect();
    try {
      const r = await c.query<{ f: string; service: boolean; anon: boolean; auth: boolean }>(
        `SELECT p.oid::regprocedure::text AS f,
                has_function_privilege('service_role', p.oid, 'EXECUTE') AS service,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.prosecdef
          ORDER BY f`,
      );
      expect(r.rows.length).toBeGreaterThanOrEqual(ANON_ATTENDU.length);
      // Aucune fonction SD « orpheline » : au moins service_role sait
      // l'appeler, sinon elle est inutilisable en prod.
      const sansService = r.rows.filter((x) => !x.service).map((x) => x.f);
      expect(sansService).toEqual([]);
      // Et rien n'est exécutable par anon en dehors de la liste blanche.
      const anonHorsListe = r.rows.filter((x) => x.anon && !ANON_ATTENDU.includes(x.f)).map((x) => x.f);
      expect(anonHorsListe).toEqual([]);
    } finally {
      await c.end();
    }
  });
});
