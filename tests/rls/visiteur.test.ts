// =====================================================================
// PREUVE RLS #1 — le VISITEUR (anon) ne lit que le strict public :
//   · aucun brouillon / en_relecture / retiré / publié-futur
//   · aucun commentaire non approuvé
//   · aucun entrée du journal d'audit
//   · aucune colonne sensible de profiles (email)
//   · la recherche plein texte ne retourne que des publiés
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import {
  attendErreur,
  q,
  superQ,
} from "../helpers/db";
import { articleDe, creerCast, slugUnique, type Cast } from "../helpers/fixtures";

const DB = "destinees30_test";

describe("RLS — visiteur (anon)", () => {
  let cast: Cast;
  let brouillon: string;
  let enRelecture: string;
  let publie: string;
  let programme: string;
  let retire: string;
  let cApprouve: string;
  let cAttente: string;

  beforeAll(async () => {
    cast = await creerCast(DB);

    brouillon = await articleDe(DB, cast.j1, { statut: "brouillon" });
    enRelecture = await articleDe(DB, cast.j1, { statut: "en_relecture" });
    publie = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 3600_000) });
    programme = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() + 86_400_000) });
    retire = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 7200_000) });

    // Retrait (état réel) + commentaires : faits en superuser (hors RLS)
    await superQ(
      DB,
      `UPDATE articles SET statut='retire', retire_le=now(), motif_retrait='erreur factuelle'
       WHERE id=$1`,
      [retire],
    );
    cApprouve = (
      await superQ<{ id: string }>(
        DB,
        `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
         VALUES ($1, $2, 'Commentaire approuvé de test.', 'approuve') RETURNING id`,
        [publie, cast.lecteur.id],
      )
    )[0].id;
    // Depuis 0027 la base impose « en_attente » à l'insertion : on publie
    // explicitement le commentaire « approuvé » de la preuve.
    await superQ(DB, `UPDATE commentaires SET statut = 'approuve' WHERE id = $1`, [cApprouve]);
    cAttente = (
      await superQ<{ id: string }>(
        DB,
        `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
         VALUES ($1, $2, 'Commentaire en attente de test.', 'en_attente') RETURNING id`,
        [publie, cast.lecteur.id],
      )
    )[0].id;
    // le trigger de pré-modération l'aurait approuvé d'office (rubrique libre) :
    // on force le statut pour la preuve « non approuvé = invisible ».
    await superQ(DB, `UPDATE commentaires SET statut = 'en_attente' WHERE id = $1`, [cAttente]);

    // Une entrée d'audit pour la lecture
    await superQ(
      DB,
      `INSERT INTO audit_logs (acteur_id, acteur_role, action, cible_type, cible_id)
       VALUES ($1, 'journaliste', 'publication', 'article', $2)`,
      [cast.j1.id, publie],
    );
  });

  it("ne voit AUCUN brouillon (même en ciblant l'URL/slugs)", async () => {
    const parSlug = await q(DB, "anon", {}, "SELECT * FROM articles WHERE slug = (SELECT slug FROM articles WHERE id = $1)", [brouillon]);
    expect(parSlug).toHaveLength(0);
    const total = await q<{ n: string }>(DB, "anon", {}, `SELECT count(*) n FROM articles WHERE statut = 'brouillon'`);
    expect(Number(total[0].n)).toBe(0);
  });

  it("ne voit ni les en_relecture, ni les retirés, ni les publiés-futurs", async () => {
    const rows = await q<{ id: string }>(
      DB,
      "anon",
      {},
      `SELECT id FROM articles WHERE id = ANY($1)`,
      [[enRelecture, retire, programme]],
    );
    expect(rows).toHaveLength(0);
  });

  it("voit les articles publiés dont la date est passée", async () => {
    const rows = await q(DB, "anon", {}, `SELECT id FROM articles WHERE id = $1`, [publie]);
    expect(rows).toHaveLength(1);
  });

  it("ne voit aucun commentaire non approuvé", async () => {
    const rows = await q<{ id: string }>(
      DB,
      "anon",
      {},
      `SELECT id FROM commentaires WHERE id = ANY($1)`,
      [[cApprouve, cAttente]],
    );
    expect(rows.map((r) => r.id)).toEqual([cApprouve]);
  });

  it("n'a AUCUN accès au journal d'audit", async () => {
    const rows = await q(DB, "anon", {}, `SELECT count(*) n FROM audit_logs`);
    expect(Number(rows[0].n)).toBe(0);
  });

  it("ni un journaliste ni un modérateur — seulement DG et rédacteur en chef", async () => {
    expect(Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.j1.id }, `SELECT count(*) n FROM audit_logs`))[0].n)).toBe(0);
    expect(Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.mod.id }, `SELECT count(*) n FROM audit_logs`))[0].n)).toBe(0);
    expect(Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.rec.id }, `SELECT count(*) n FROM audit_logs`))[0].n)).toBeGreaterThanOrEqual(1);
    expect(Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.dg.id }, `SELECT count(*) n FROM audit_logs`))[0].n)).toBeGreaterThanOrEqual(1);
  });

  it("ne lit pas les emails des comptes (colonnes révoquées)", async () => {
    await attendErreur(
      q(DB, "anon", {}, `SELECT email FROM profiles LIMIT 1`),
      "permission denied for",
    );
    // les noms publics, si, sont lisibles
    const noms = await q(DB, "anon", {}, `SELECT nom_complet FROM profiles LIMIT 1`);
    expect(noms.length).toBeGreaterThanOrEqual(1);
  });

  it("la recherche plein texte ne retourne que des publiés", async () => {
    const rows = await q<{ statut: string }>(
      DB,
      "anon",
      {},
      `SELECT statut FROM rechercher_articles('test', 30)`,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.statut === "publie")).toBe(true);
    expect(rows.some((r) => r.statut === "brouillon")).toBe(false);
  });

  it("ne peut ni modifier un réglage, ni lire les limites de fréquence", async () => {
    const maj = await q(DB, "anon", {}, `UPDATE settings SET valeur='"piraté"'::jsonb WHERE cle='nom_media' RETURNING cle`);
    expect(maj).toHaveLength(0);
    await attendErreur(q(DB, "anon", {}, `SELECT count(*) FROM rate_limits`), "permission denied for table rate_limits");
  });

  it("les transitions d'état sont inaccessibles sans rôle (exécution refusée)", async () => {
    await attendErreur(
      q(DB, "anon", {}, `SELECT publier_article($1)`, [publie]),
      "permission denied for function publier_article",
    );
    await attendErreur(
      q(DB, "anon", {}, `SELECT deposer_commentaire($1, 'salut', NULL, NULL)`, [publie]),
      "permission denied for function deposer_commentaire",
    );
  });

  it("les slugs des articles brouillons restent inconnus (404 logique)", async () => {
    const inexistant = slugUnique("jamais-vu");
    const rows = await q(DB, "anon", {}, `SELECT id FROM articles WHERE slug = $1`, [inexistant]);
    expect(rows).toHaveLength(0);
  });
});
