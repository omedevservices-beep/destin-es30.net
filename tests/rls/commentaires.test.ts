// =====================================================================
// PREUVE RLS #4 — COMMENTAIRES (spec « Commentaires et modération »)
//   · modération SYSTÉMATIQUE avant publication (décision du fondateur,
//     16/12/2026, migration 0027) : le réglage de pré-modération par
//     rubrique est conservé en base mais ne publie plus d'office
//   · signalement → file de modération (3)
//   · modération : approuver / refuser (motif) / masquer / bannir
//   · limite de fréquence10 /10 min, banni bloqué
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { attendErreur, creerUtilisateur, q, superQ, withRole } from "../helpers/db";
import { articleDe, creerCast, slugUnique, type Cast } from "../helpers/fixtures";

const DB = "destinees30_test";

async function deposer(sub: string, article: string, contenu: string, ip?: string) {
  return withRole(DB, "authenticated", { sub, ip }, async (c) => {
    const r = await c.query<{ id: string }>(
      `SELECT deposer_commentaire($1, $2, NULL, $3) AS id`,
      [article, contenu, ip ?? null],
    );
    return r.rows[0].id;
  });
}

describe("Commentaires et modération", () => {
  let cast: Cast;
  let artLibre: string;   // rubrique SANS pré-modération → approuvé d'office
  let artPreMod: string;  // rubrique AVEC pré-modération → en attente

  beforeAll(async () => {
    cast = await creerCast(DB);
    artLibre = await articleDe(DB, cast.j1, { statut: "publie", rubrique: "politique", publieLe: new Date(Date.now() - 1000) });
    artPreMod = await articleDe(DB, cast.j1, { statut: "publie", rubrique: "culture", publieLe: new Date(Date.now() - 1000) });
    // active la pré-modération sur la rubrique culture (réglable par rubrique)
    await superQ(DB, `UPDATE rubriques SET pre_moderation = true WHERE slug = 'culture'`);
  });

  it("rubrique SANS pré-modération : le commentaire attend AUSSI la modération (0027), invisible du public", async () => {
    const id = await deposer(cast.lecteur.id, artLibre, "Premier commentaire soumis à la modération.");
    const statut = (await superQ<{ statut: string }>(DB, `SELECT statut FROM commentaires WHERE id=$1`, [id]))[0].statut;
    expect(statut).toBe("en_attente");
    // invisible par anon tant que la rédaction n'a pas approuvé
    expect(await q(DB, "anon", {}, `SELECT id FROM commentaires WHERE id=$1`, [id])).toHaveLength(0);
    // même un statut forcé à l'insertion est ramené à « en_attente » par la base
    const force = await superQ<{ statut: string }>(
      DB,
      `INSERT INTO commentaires (article_id, auteur_id, contenu, statut) VALUES ($1, $2, 'Tentative de statut forcé.', 'approuve') RETURNING statut`,
      [artLibre, cast.lecteur.id],
    );
    expect(force[0].statut).toBe("en_attente");
  });

  it("rubrique AVEC pré-modération : le commentaire reste invisible tant qu'il n'est pas approuvé", async () => {
    const id = await deposer(cast.lecteur.id, artPreMod, "Commentaire soumis à pré-modération.");
    const statut = (await superQ<{ statut: string }>(DB, `SELECT statut FROM commentaires WHERE id=$1`, [id]))[0].statut;
    expect(statut).toBe("en_attente");
    // invisible du public (preuve DoD)
    expect(await q(DB, "anon", {}, `SELECT id FROM commentaires WHERE id=$1`, [id])).toHaveLength(0);
    // visible de la modération
    expect(await q(DB, "authenticated", { sub: cast.mod.id }, `SELECT id FROM commentaires WHERE id=$1`, [id])).toHaveLength(1);

    // le modérateur approuve → devient public
    await withRole(DB, "authenticated", { sub: cast.mod.id }, (c) =>
      c.query(`SELECT moderer_commentaire($1, 'approuver', NULL)`, [id]),
    );
    expect(await q(DB, "anon", {}, `SELECT id FROM commentaires WHERE id=$1`, [id])).toHaveLength(1);
    // audit de la modération
    const aud = await superQ(DB, `SELECT 1 x FROM audit_logs WHERE cible_id=$1 AND action='moderation_commentaire'`, [id]);
    expect(aud).toHaveLength(1);
  });

  it("un lecteur ne peut PAS modérer (matrice du cahier)", async () => {
    const id = await deposer(cast.lecteur.id, artPreMod, "À modérer par la rédaction.");
    await attendErreur(
      withRole(DB, "authenticated", { sub: cast.lecteur.id }, (c) =>
        c.query(`SELECT moderer_commentaire($1, 'approuver', NULL)`, [id]),
      ),
      "DROIT: modération réservée",
    );
  });

  it("refuser exige un motif ; masquer aussi", async () => {
    const id = await deposer(cast.lecteur.id, artPreMod, "Propos à refuser.");
    await attendErreur(
      withRole(DB, "authenticated", { sub: cast.mod.id }, (c) =>
        c.query(`SELECT moderer_commentaire($1, 'refuser', '')`, [id]),
      ),
      "VALIDATION: motif obligatoire",
    );
    await withRole(DB, "authenticated", { sub: cast.mod.id }, (c) =>
      c.query(`SELECT moderer_commentaire($1, 'refuser', $2)`, [id, "Hors charte de modération"]),
    );
    const r = await superQ<{ statut: string; motif: string }>(
      DB,
      `SELECT statut, motif FROM commentaires WHERE id=$1`,
      [id],
    );
    expect(r[0].statut).toBe("refuse");
    expect(r[0].motif).toBe("Hors charte de modération");
    // refusé → invisible du public
    expect(await q(DB, "anon", {}, `SELECT id FROM commentaires WHERE id=$1`, [id])).toHaveLength(0);
  });

  it("3 signalements → le commentaire rejoint la file (statut signalé)", async () => {
    const id = await deposer(cast.lecteur.id, artLibre, "Commentaire qui sera signalé trois fois.");
    // seul un commentaire publié peut être signalé : la rédaction l'approuve d'abord
    await withRole(DB, "authenticated", { sub: cast.mod.id }, (c) =>
      c.query(`SELECT moderer_commentaire($1, 'approuver', NULL)`, [id]),
    );
    //3 lecteurs différents signalent
    const signalants = [
      cast.lecteur.id,
      cast.j1.id,
      cast.j2.id,
    ];
    for (const sub of signalants) {
      await withRole(DB, "authenticated", { sub }, (c) =>
        c.query(`SELECT signaler_commentaire($1, NULL)`, [id]),
      );
    }
    const r = await superQ<{ statut: string; signalements: number }>(
      DB,
      `SELECT statut, signalements FROM commentaires WHERE id=$1`,
      [id],
    );
    expect(r[0].signalements).toBe(3);
    expect(r[0].statut).toBe("signale");
    // retiré de la vue publique
    expect(await q(DB, "anon", {}, `SELECT id FROM commentaires WHERE id=$1`, [id])).toHaveLength(0);
  });

  it("bannissement d'un auteur : plus de dépôt possible, levée par le DG", async () => {
    const cible = await deposer(cast.lecteur.id, artLibre, "Un dernier commentaire avant bannissement.");
    await withRole(DB, "authenticated", { sub: cast.mod.id }, (c) =>
      c.query(`SELECT bannir_auteur($1, $2)`, [cible, "Récidive de propos injurieux"]),
    );
    const banni = (await superQ<{ banni: boolean }>(DB, `SELECT banni FROM profiles WHERE id=$1`, [cast.lecteur.id]))[0];
    expect(banni.banni).toBe(true);

    await attendErreur(deposer(cast.lecteur.id, artLibre, "Tentative après bannissement."), "DROIT: compte inactif ou banni");

    await withRole(DB, "authenticated", { sub: cast.dg.id }, (c) =>
      c.query(`SELECT debannir_utilisateur($1, $2)`, [cast.lecteur.id, "Erreur de modération"]),
    );
    const encore = (await superQ<{ banni: boolean }>(DB, `SELECT banni FROM profiles WHERE id=$1`, [cast.lecteur.id]))[0];
    expect(encore.banni).toBe(false);
    // après levée : ça passe de nouveau
    await deposer(cast.lecteur.id, artLibre, "Commentaire après levée du bannissement.");
  });

  it("limite de fréquence :10 commentaires /10 minutes puis refus", async () => {
    // compte neuf : depuis 0027 le quota d'un compte est compté par compte
    // (et non plus par IP), les dépôts des tests précédents ne doivent pas compter
    const presse = await creerUtilisateur(DB, { email: `${slugUnique("presse")}@test.local`, nom: "Lecteur pressé" });
    const ip = `ip-freq-${slugUnique("x")}`;
    for (let i = 1; i <= 10; i++) {
      await deposer(presse.id, artLibre, `Message de fréquence numéro ${i}.`, ip);
    }
    await attendErreur(
      deposer(presse.id, artLibre, "Onzième message trop rapide.", ip),
      "FREQUENCE:",
    );
  });

  it("un article non publié n'accepte aucun commentaire", async () => {
    const brouillon = await articleDe(DB, cast.j1, { statut: "brouillon" });
    await attendErreur(
      deposer(cast.lecteur.id, brouillon, "Commentaire sur un brouillon."),
      "VALIDATION: article indisponible",
    );
  });

  it("un visiteur ne dépose pas de commentaire (fonction verrouillée)", async () => {
    await attendErreur(
      q(DB, "anon", {}, `SELECT deposer_commentaire($1, 'salut', NULL, NULL)`, [artLibre]),
      "permission denied for function deposer_commentaire",
    );
  });
});
