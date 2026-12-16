// =====================================================================
// PREUVE RLS #3 — WORKFLOW COMPLET (DoD : brouillon → relecture →
// publication → push) + journal d'audit immuable + droit de regard.
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { attendErreur, q, superQ, withRole } from "../helpers/db";
import { articleDe, creerCast, type Cast } from "../helpers/fixtures";

const DB = "destinees30_test";

async function rpc(sub: string, appel: string, params: unknown[] = []) {
  return withRole(DB, "authenticated", { sub }, async (c) => {
    await c.query(`SELECT ${appel}`, params);
  });
}

describe("Workflow éditorial + audit immuable", () => {
  let cast: Cast;

  beforeAll(async () => {
    cast = await creerCast(DB);
  });

  it("parcours complet : brouillon → en_relecture → publié → push en file", async () => {
    const art = await articleDe(DB, cast.j1, { statut: "brouillon", titre: "Article parcours" });

    //1. journaliste soumet
    await rpc(cast.j1.id, `soumettre_en_relecture($1)`, [art]);
    const statut = (await superQ<{ statut: string }>(DB, `SELECT statut FROM articles WHERE id=$1`, [art]))[0].statut;
    expect(statut).toBe("en_relecture");

    //2. le journaliste NE PUBLIE PAS
    await attendErreur(rpc(cast.j1.id, `publier_article($1)`, [art]), "DROIT:");

    //3. le modérateur non plus
    await attendErreur(rpc(cast.mod.id, `publier_article($1)`, [art]), "DROIT:");

    //4. le rédacteur en chef publie
    await rpc(cast.rec.id, `publier_article($1)`, [art]);
    const publie = await superQ<{ statut: string; publie_le: Date; validateur_id: string }>(
      DB,
      `SELECT statut, publie_le, validateur_id FROM articles WHERE id=$1`,
      [art],
    );
    expect(publie[0].statut).toBe("publie");
    expect(publie[0].publie_le).toBeTruthy();
    expect(publie[0].validateur_id).toBe(cast.rec.id);

    //5. push en file d'attente (message_id unique = anti-doublon)
    const envois = await superQ<{ message_id: string; statut: string; chapo_140: string; lien: string }>(
      DB,
      `SELECT message_id, statut, chapo_140, lien FROM push_envois WHERE article_id=$1`,
      [art],
    );
    expect(envois).toHaveLength(1);
    expect(envois[0].statut).toBe("en_attente");
    expect(envois[0].chapo_140.length).toBeLessThanOrEqual(140);
    expect(envois[0].lien).toContain("/article/");

    //6. l'article est visible par le visiteur, la révision archivée + audit écrit
    expect(
      await q(DB, "anon", {}, `SELECT id FROM articles WHERE id=$1`, [art]),
    ).toHaveLength(1);
    const revs = await superQ<{ motif: string }>(
      DB,
      `SELECT version, motif FROM article_revisions WHERE article_id=$1 ORDER BY version`,
      [art],
    );
    // 2 snapshots : à la soumission puis à la publication
    expect(revs).toHaveLength(2);
    expect(revs[0].motif).toBe("soumission en relecture");
    expect(revs[1].motif).toBe("publication");
    const audits = await superQ<{ action: string; acteur_role: string }>(
      DB,
      `SELECT action, acteur_role FROM audit_logs WHERE cible_id=$1 ORDER BY id`,
      [art],
    );
    expect(audits.map((a) => a.action)).toEqual(["soumission_relecture", "publication"]);
    expect(audits[1].acteur_role).toBe("redacteur_en_chef");
  });

  it("le retrait exige un motif et annule le push en attente", async () => {
    const art = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 1000) });

    await attendErreur(rpc(cast.rec.id, `retirer_article($1, '')`, [art]), "VALIDATION: motif de retrait");
    await attendErreur(rpc(cast.j1.id, `retirer_article($1, 'motif')`, [art]), "DROIT:");

    await rpc(cast.dg.id, `retirer_article($1, $2)`, [art, "Erreur factuelle avérée"]);
    const r = await superQ<{ statut: string; motif_retrait: string; retire_le: Date }>(
      DB,
      `SELECT statut, motif_retrait, retire_le FROM articles WHERE id=$1`,
      [art],
    );
    expect(r[0].statut).toBe("retire");
    expect(r[0].motif_retrait).toBe("Erreur factuelle avérée");
    expect(r[0].retire_le).toBeTruthy();

    const envoi = await superQ<{ statut: string }>(DB, `SELECT statut FROM push_envois WHERE article_id=$1`, [art]);
    if (envoi.length) expect(envoi[0].statut).toBe("annule");

    // retrait journalisé
    const aud = await superQ(DB, `SELECT 1 x FROM audit_logs WHERE cible_id=$1 AND action='retrait'`, [art]);
    expect(aud).toHaveLength(1);

    // l'article retiré disparaît du public
    expect(await q(DB, "anon", {}, `SELECT id FROM articles WHERE id=$1`, [art])).toHaveLength(0);
  });

  it("la rectification exige un motif, archive une révision et journalise", async () => {
    const art = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 1000) });

    await attendErreur(
      rpc(cast.rec.id, `rectifier_article($1, '  ', NULL, NULL, NULL)`, [art]),
      "VALIDATION: motif de rectification",
    );
    await attendErreur(
      rpc(cast.j1.id, `rectifier_article($1, 'correction', NULL, NULL, NULL)`, [art]),
      "DROIT:",
    );

    await rpc(cast.rec.id, `rectifier_article($1, $2, $3, NULL, NULL)`, [
      art,
      "Chiffre corrigé après vérification",
      "Titre rectifié",
    ]);
    const a = await superQ<{ rectifie_le: Date; titre: string }>(
      DB,
      `SELECT rectifie_le, titre FROM articles WHERE id=$1`,
      [art],
    );
    expect(a[0].rectifie_le).toBeTruthy();
    expect(a[0].titre).toBe("Titre rectifié");

    const revs = await superQ<{ motif: string }>(DB, `SELECT motif FROM article_revisions WHERE article_id=$1`, [art]);
    expect(revs).toHaveLength(1);
    expect(revs[0].motif).toContain("rectification:");
    const aud = await superQ(DB, `SELECT 1 x FROM audit_logs WHERE cible_id=$1 AND action='rectification'`, [art]);
    expect(aud).toHaveLength(1);
  });

  it("la programmation exige une date future, puis cron la publie", async () => {
    const art = await articleDe(DB, cast.j1, { statut: "brouillon" });

    await attendErreur(
      rpc(cast.rec.id, `programmer_article($1, $2)`, [art, new Date(Date.now() - 1000)]),
      "VALIDATION: la date de publication doit être future",
    );

    const dans2min = new Date(Date.now() + 120_000);
    await rpc(cast.rec.id, `programmer_article($1, $2)`, [art, dans2min]);
    const r = await superQ<{ statut: string; publie_le: Date }>(
      DB,
      `SELECT statut, publie_le FROM articles WHERE id=$1`,
      [art],
    );
    expect(r[0].statut).toBe("publie");
    // pas encore due : ni visible publiquement, ni en file push
    expect(await q(DB, "anon", {}, `SELECT id FROM articles WHERE id=$1`, [art])).toHaveLength(0);
    expect(await superQ(DB, `SELECT 1 x FROM push_envois WHERE article_id=$1`, [art])).toHaveLength(0);

    // la date passe (simulée) → le cron (rôle serveur, revue point8 :
    // publier_programmes retirée de anon) publie + enfile le push
    await superQ(DB, `UPDATE articles SET publie_le = now() - interval '1 minute' WHERE id=$1`, [art]);
    const n = await q<{ n: string }>(DB, "service_role", {}, `SELECT publier_programmes() n`);
    expect(Number(n[0].n)).toBeGreaterThanOrEqual(1);

    expect(await q(DB, "anon", {}, `SELECT id FROM articles WHERE id=$1`, [art])).toHaveLength(1);
    expect(await superQ(DB, `SELECT 1 x FROM push_envois WHERE article_id=$1`, [art])).toHaveLength(1);
    const aud = await superQ<{ acteur_role: string }>(
      DB,
      `SELECT acteur_role FROM audit_logs WHERE cible_id=$1 AND action='publication'`,
      [art],
    );
    expect(aud[0].acteur_role).toBe("systeme");
  });

  it("le journal d'audit est IMMUABLE (aucune mise à jour, aucune suppression)", async () => {
    const cible = await superQ<{ id: string }>(DB, `SELECT id FROM audit_logs ORDER BY id LIMIT 1`);
    expect(cible.length).toBe(1);

    // même en superuser (donc aussi service_role) : trigger bloquant art.5
    await attendErreur(
      superQ(DB, `UPDATE audit_logs SET action='falsifié' WHERE id=$1`, [cible[0].id]),
      "TABLE_IMMUABLE",
    );
    await attendErreur(
      superQ(DB, `DELETE FROM audit_logs WHERE id=$1`, [cible[0].id]),
      "TABLE_IMMUABLE",
    );

    // la direction ne peut pas non plus (RLS : lecture seule)
    const maj = await q(
      DB,
      "authenticated",
      { sub: cast.dg.id },
      `UPDATE audit_logs SET action='x' RETURNING id`,
    );
    expect(maj).toHaveLength(0);

    // les révisions sont immuables aussi
    const rev = await superQ<{ id: string }>(DB, `SELECT id FROM article_revisions LIMIT 1`);
    if (rev.length) {
      await attendErreur(
        superQ(DB, `UPDATE article_revisions SET motif='x' WHERE id=$1`, [rev[0].id]),
        "TABLE_IMMUABLE",
      );
      await attendErreur(
        superQ(DB, `DELETE FROM article_revisions WHERE id=$1`, [rev[0].id]),
        "TABLE_IMMUABLE",
      );
    }
  });

  it("statistiques : réservées à la direction, jsonb exploitable", async () => {
    await attendErreur(q(DB, "authenticated", { sub: cast.lecteur.id }, `SELECT stats_tableau_bord()`), "DROIT:");
    await attendErreur(q(DB, "authenticated", { sub: cast.j1.id }, `SELECT stats_tableau_bord()`), "DROIT:");
    const rows = await q<{ stats_tableau_bord: Record<string, unknown> }>(
      DB,
      "authenticated",
      { sub: cast.dg.id },
      `SELECT stats_tableau_bord()`,
    );
    const s = rows[0].stats_tableau_bord;
    expect(typeof s.articles_publies).toBe("number");
    expect(Array.isArray(s.top_rubriques)).toBe(true);
    expect(typeof s.abonnes_push).toBe("number");
  });

  it("la suppression définitive (DG) archive l'histoire dans l'audit", async () => {
    const art = await articleDe(DB, cast.j1, { statut: "brouillon" });
    await rpc(cast.j1.id, `soumettre_en_relecture($1)`, [art]);

    await attendErreur(rpc(cast.rec.id, `supprimer_article($1)`, [art]), "DROIT:");
    // 0022 : le DG supprime aussi un article publié (décision du fondateur)
    const pub = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 1000) });
    await rpc(cast.dg.id, `supprimer_article($1)`, [pub]);
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id=$1`, [pub])).toHaveLength(0);

    await rpc(cast.dg.id, `supprimer_article($1)`, [art]);
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id=$1`, [art])).toHaveLength(0);
    expect(await superQ(DB, `SELECT 1 x FROM article_revisions WHERE article_id=$1`, [art])).toHaveLength(0);
    const aud = await superQ<{ details: { revisions: number } }>(
      DB,
      `SELECT details FROM audit_logs WHERE cible_id=$1 AND action='suppression_definitive'`,
      [art],
    );
    expect(aud).toHaveLength(1);
    expect(aud[0].details.revisions).toBe(1);
  });
});
