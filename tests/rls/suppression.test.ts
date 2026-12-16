// =====================================================================
// VERROU SUPPRESSION — migrations 0012 puis 0022 (décision du fondateur) :
//   · le directeur général supprime TOUT article, même publié ou retiré,
//     par la RPC supprimer_article() ; la suppression est journalisée
//   · tout autre chemin (DELETE brut, superuser) reste refusé pour un
//     article publié/retiré : le trigger BEFORE DELETE ne s'ouvre qu'à la RPC
//   · un article jamais publié reste supprimable (régression)
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { attendErreur, q, superQ } from "../helpers/db";
import { articleDe, creerCast, type Cast } from "../helpers/fixtures";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";

const DB = "destinees30_test";

async function rpc(sub: string, appel: string, params: unknown[] = []): Promise<void> {
  await q(DB, "authenticated", { sub }, `SELECT ${appel}`, params);
}

describe("Suppression des articles (0012 + 0022)", () => {
  let cast: Cast;

  beforeAll(async () => {
    cast = await creerCast(DB);
  });

  it("RPC (DG) : un article RETIRÉ (ex-publié) est supprimé et journalisé", async () => {
    const id = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 1000) });
    await rpc(cast.dg.id, `retirer_article($1, $2)`, [id, "Erreur factuelle corrigée"]);

    const etat = await superQ<{ statut: string; publie_le: Date }>(
      DB,
      `SELECT statut, publie_le FROM articles WHERE id = $1`,
      [id],
    );
    expect(etat[0].statut).toBe("retire");

    await rpc(cast.dg.id, `supprimer_article($1)`, [id]);
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id = $1`, [id])).toHaveLength(0);
    const aud = await superQ<{ details: { statut: string } }>(
      DB,
      `SELECT details FROM audit_logs WHERE cible_id = $1 AND action = 'suppression_definitive'`,
      [id],
    );
    expect(aud[0].details.statut).toBe("retire");
  });

  it("RPC : un autre rôle que le DG ne supprime jamais (même un rédacteur en chef)", async () => {
    const id = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 1000) });
    await attendErreur(rpc(cast.rec.id, `supprimer_article($1)`, [id]), "DROIT:");
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id = $1`, [id])).toHaveLength(1);
  });

  it("RPC (DG) : un article PUBLIÉ est supprimé, ses notifications en file sont annulées", async () => {
    const id = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 1000) });
    const envoi = await superQ<{ id: string }>(
      DB,
      `INSERT INTO push_envois (article_id, titre, chapo_140, lien, statut)
       VALUES ($1, 'Titre test', 'Chapô test', '/article/test', 'en_attente') RETURNING id`,
      [id],
    );
    await rpc(cast.dg.id, `supprimer_article($1)`, [id]);
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id = $1`, [id])).toHaveLength(0);
    // La ligne d'envoi reste (article_id remis à NULL par la clé étrangère), mais annulée
    const envois = await superQ<{ statut: string; article_id: string | null }>(
      DB,
      `SELECT statut, article_id FROM push_envois WHERE id = $1`,
      [envoi[0].id],
    );
    expect(envois[0]).toEqual({ statut: "annule", article_id: null });
  });

  it("trigger : même un DELETE brut (direction RLS) échoue sur un publié", async () => {
    const id = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 1000) });
    await attendErreur(
      q(DB, "authenticated", { sub: cast.dg.id }, `DELETE FROM articles WHERE id = $1`, [id]),
      "suppression définitive interdite",
    );
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id = $1`, [id])).toHaveLength(1);
  });

  it("trigger : même le superuser (BYPASSRLS) ne supprime pas un retraité", async () => {
    const id = await articleDe(DB, cast.j1, { statut: "publie", publieLe: new Date(Date.now() - 1000) });
    await rpc(cast.dg.id, `retirer_article($1, $2)`, [id, "Motif de retrait de test"]);
    await attendErreur(
      superQ(DB, `DELETE FROM articles WHERE id = $1`, [id]),
      "suppression définitive interdite",
    );
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id = $1`, [id])).toHaveLength(1);
  });

  it("régession : un brouillon jamais publié reste supprimable (RPC + brut)", async () => {
    const id = await articleDe(DB, cast.j1, { statut: "brouillon" });
    await rpc(cast.dg.id, `supprimer_article($1)`, [id]);
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id = $1`, [id])).toHaveLength(0);

    // DELETE brut (direction, RLS) d'un jamais-publié : autorisé par le trigger
    const id2 = await articleDe(DB, cast.j1, { statut: "brouillon" });
    await q(DB, "authenticated", { sub: cast.dg.id }, `DELETE FROM articles WHERE id = $1`, [id2]);
    expect(await superQ(DB, `SELECT 1 x FROM articles WHERE id = $1`, [id2])).toHaveLength(0);
  });
});
