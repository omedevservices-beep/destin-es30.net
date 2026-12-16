// =====================================================================
// PREUVE RLS #2 — rôles et articles (matrice du cahier §3.3)
//   · le journaliste ne modifie QUE SES brouillons
//   · toute création démarre en brouillon
//   · seul un membre de la direction modifie un article publié
//   · un compte désactivé n'a plus aucun droit
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { attendErreur, q, superQ } from "../helpers/db";
import { articleDe, creerCast, type Cast } from "../helpers/fixtures";

const DB = "destinees30_test";

describe("RLS — rédaction et rôles", () => {
  let cast: Cast;
  let brouillonJ1: string;
  let brouillonJ2: string;
  let publie: string;

  beforeAll(async () => {
    cast = await creerCast(DB);
    brouillonJ1 = await articleDe(DB, cast.j1, { statut: "brouillon", titre: "Brouillon de J1" });
    brouillonJ2 = await articleDe(DB, cast.j2, { statut: "brouillon", titre: "Brouillon de J2" });
    publie = await articleDe(DB, cast.j1, {
      statut: "publie",
      publieLe: new Date(Date.now() - 3600_000),
      titre: "Publié de J1",
    });
  });

  it("le journaliste crée SON article (brouillon) via RLS", async () => {
    const rows = await q<{ id: string }>(
      DB,
      "authenticated",
      { sub: cast.j1.id },
      `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut)
       SELECT $1, 'Nouveau brouillon', 'Chapô de test suffisamment long.', $2::jsonb,
              r.id, $3, 'brouillon'
       FROM rubriques r WHERE r.slug = 'politique'
       RETURNING id`,
      ["nouveau-brouillon-j1", JSON.stringify({ type: "doc" }), cast.j1.id],
    );
    expect(rows).toHaveLength(1);
  });

  it("impossible de créer directement un article « publié » (le workflow impose brouillon)", async () => {
    await attendErreur(
      q(
        DB,
        "authenticated",
        { sub: cast.j1.id },
        `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut)
         SELECT $1, 'Saut de workflow', 'Chapô de test suffisamment long.', '{}'::jsonb,
                r.id, $2, 'publie'
         FROM rubriques r WHERE r.slug = 'politique'`,
        ["saut-de-workflow", cast.j1.id],
      ),
      "violates row-level security policy",
    );
  });

  it("impossible de signer un article d'un autre journaliste", async () => {
    await attendErreur(
      q(
        DB,
        "authenticated",
        { sub: cast.j1.id },
        `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut)
         SELECT $1, 'Usurpation', 'Chapô de test suffisamment long.', '{}'::jsonb,
                r.id, $2, 'brouillon'
         FROM rubriques r WHERE r.slug = 'politique'`,
        ["usurpation-auteur", cast.j2.id],
      ),
      "violates row-level security policy",
    );
  });

  it("un journaliste ne voit pas les brouillons des autres", async () => {
    const siens = await q(DB, "authenticated", { sub: cast.j1.id }, `SELECT id FROM articles WHERE id = ANY($1)`, [
      [brouillonJ1, brouillonJ2],
    ]);
    expect(siens).toHaveLength(1);
    expect(siens[0].id).toBe(brouillonJ1);
  });

  it("un journaliste ne modifie PAS le brouillon d'un collègue (0 ligne)", async () => {
    const rows = await q(
      DB,
      "authenticated",
      { sub: cast.j1.id },
      `UPDATE articles SET titre = 'Piraté' WHERE id = $1 RETURNING id`,
      [brouillonJ2],
    );
    expect(rows).toHaveLength(0);
  });

  it("un journaliste modifie SES brouillons", async () => {
    const rows = await q(
      DB,
      "authenticated",
      { sub: cast.j1.id },
      `UPDATE articles SET titre = 'Brouillon de J1 modifié' WHERE id = $1 RETURNING id`,
      [brouillonJ1],
    );
    expect(rows).toHaveLength(1);
  });

  it("personne hors direction ne modifie un article publié (même son auteur)", async () => {
    for (const sub of [cast.j1.id, cast.mod.id]) {
      const rows = await q(
        DB,
        "authenticated",
        { sub },
        `UPDATE articles SET titre = 'Tentative' WHERE id = $1 RETURNING id`,
        [publie],
      );
      expect(rows).toHaveLength(0);
    }
  });

  it("la direction (rédacteur en chef) modifie un article publié", async () => {
    const rows = await q(
      DB,
      "authenticated",
      { sub: cast.rec.id },
      `UPDATE articles SET titre = 'Titre rectifié par la direction' WHERE id = $1 RETURNING id`,
      [publie],
    );
    expect(rows).toHaveLength(1);
  });

  it("un visiteur ne crée ni ne modifie rien", async () => {
    await attendErreur(
      q(
        DB,
        "anon",
        {},
        `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut)
         SELECT 'anonyme', 'X', 'Chapô de test suffisamment long.', '{}'::jsonb, r.id, $1, 'brouillon'
         FROM rubriques r WHERE r.slug = 'politique'`,
        [cast.j1.id],
      ),
      "violates row-level security policy",
    );
    const rows = await q(DB, "anon", {}, `UPDATE articles SET titre='X' WHERE id = $1 RETURNING id`, [brouillonJ1]);
    expect(rows).toHaveLength(0);
  });

  it("un compte DÉSACTIVÉ perd tous ses droits d'écriture", async () => {
    await attendErreur(
      q(
        DB,
        "authenticated",
        { sub: cast.inactif.id },
        `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut)
         SELECT 'inactif-ecrit', 'X', 'Chapô de test suffisamment long.', '{}'::jsonb,
                r.id, $1, 'brouillon'
         FROM rubriques r WHERE r.slug = 'politique'`,
        [cast.inactif.id],
      ),
      "violates row-level security policy",
    );
    // il ne voit plus que le public : jamais un brouillon
    const vues = await q<{ statut: string }>(
      DB,
      "authenticated",
      { sub: cast.inactif.id },
      `SELECT statut FROM articles`,
    );
    expect(vues.length).toBeGreaterThan(0);
    expect(vues.every((r) => r.statut === "publie")).toBe(true);
  });

  it("seul le directeur général supprime un article (et jamais un publié)", async () => {
    const cible = await articleDe(DB, cast.j1, { statut: "brouillon" });
    // modérateur :0 ligne
    expect(
      await q(DB, "authenticated", { sub: cast.mod.id }, `DELETE FROM articles WHERE id = $1 RETURNING id`, [cible]),
    ).toHaveLength(0);
    // journaliste :0 ligne
    expect(
      await q(DB, "authenticated", { sub: cast.j1.id }, `DELETE FROM articles WHERE id = $1 RETURNING id`, [cible]),
    ).toHaveLength(0);
    // DG : OK
    expect(
      await q(DB, "authenticated", { sub: cast.dg.id }, `DELETE FROM articles WHERE id = $1 RETURNING id`, [cible]),
    ).toHaveLength(1);
    // et le publié ne part pas (statut protégé par la règle métier via RPC)
    const reste = await superQ(DB, `SELECT statut FROM articles WHERE id = $1`, [publie]);
    expect(reste[0].statut).toBe("publie");
  });
});
