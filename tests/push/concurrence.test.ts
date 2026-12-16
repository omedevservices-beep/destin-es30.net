// =====================================================================
// PUSH CONCURRENT (priorité4) — preuve qu'aucun abonné ne reçoit deux
// fois la même notification :
//  1. deux traitements simultanés → zéro double envoi
//   2. réclamation atomique 'en_attente'→'en_cours' : deux claimers
//     sans verrou (simulation Edge Function) ne prennent jamais le même
//     envoi
//   3. lease : un envoi 'en_cours' abandonné est repris après10 min
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { superQ } from "../helpers/db";
import { traiterFilePush, type ResultatEnvoi } from "../../src/lib/server/push";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";
process.env.PUSH_SEND_MODE = "mock";

const DB = "destinees30_test";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function insererEnvoi(rubrique: string): Promise<string> {
  const rows = await superQ<{ id: string }>(
    DB,
    `INSERT INTO push_envois (rubrique, titre, chapo_140, lien, urgent, statut)
     VALUES ($1, 'Notification concurrente', 'Chapô de test de concurrence push.', 'https://destinees30.net/article/concurrence', false, 'en_attente')
     RETURNING id`,
    [rubrique],
  );
  return rows[0].id;
}

describe("Push — aucun double envoi entre déclencheurs concurrents", () => {
  const envoiIds: string[] = [];

  beforeAll(async () => {
    await superQ(DB, `DELETE FROM push_envois_destinataires`);
    await superQ(DB, `DELETE FROM push_envois`);
    await superQ(DB, `DELETE FROM push_subscriptions`);

    //3 abonnés « politique » +1 « sport »
    for (let i = 0; i < 3; i++) {
      await superQ(
        DB,
        `INSERT INTO push_subscriptions (endpoint, p256dh, auth, rubriques, urgent, actif)
         VALUES ($1, 'cle-p256dh', 'cle-auth', ARRAY['politique'], false, true)`,
        [`https://push.example.com/conc-${i}-${Date.now()}`],
      );
    }
    await superQ(
      DB,
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, rubriques, urgent, actif)
       VALUES ($1, 'cle-p256dh', 'cle-auth', ARRAY['sport'], false, true)`,
      [`https://push.example.com/conc-sport-${Date.now()}`],
    );

    //3 envois en attente (rubrique politique)
    envoiIds.push(await insererEnvoi("politique"));
    envoiIds.push(await insererEnvoi("politique"));
    envoiIds.push(await insererEnvoi("politique"));
  });

  it("deux traitements simultanés : chaque notification × abonné est envoyée UNE SEULE fois", async () => {
    const comptes = new Map<string, number>();
    const envoyer = async (
      ab: { endpoint: string },
      msg: { data: { message_id: string } },
    ): Promise<ResultatEnvoi> => {
      const cle = `${msg.data.message_id}|${ab.endpoint}`;
      comptes.set(cle, (comptes.get(cle) ?? 0) + 1);
      await sleep(15); // tient le verrou plus longtemps → vraie concurrence
      return { ok: true };
    };

    const [a, b] = await Promise.all([traiterFilePush(envoyer), traiterFilePush(envoyer)]);

    //1. pas un seul couple (envoi, abonné) envoyé deux fois
    expect(comptes.size).toBeGreaterThan(0);
    for (const [, n] of comptes) expect(n).toBe(1);

    //2. tous les envois traités exactement une fois (somme des claims)
    expect(a.traites + b.traites).toBe(3);

    //3. la fréquence tient :1 seule place horaire par abonné sur tout le lot
    //   (3 envois mais3 abonnés politique →3 envois max)
    const envoyes = await superQ<{ n: string }>(
      DB,
      `SELECT count(*)::text AS n FROM push_envois_destinataires WHERE statut = 'envoye'`,
    );
    expect(Number(envoyes[0].n)).toBe(3);

    //4. l'abonné « sport » n'a jamais été envoyé
    const sport = await superQ<{ n: string }>(
      DB,
      `SELECT count(*)::text AS n FROM push_envois_destinataires d
         JOIN push_subscriptions s ON s.id = d.subscription_id
        WHERE s.rubriques = ARRAY['sport'] AND d.statut = 'envoye'`,
    );
    expect(Number(sport[0].n)).toBe(0);

    //5. aucun envoi ne reste réclamé ni en attente : tout est clos
    const ouverts = await superQ<{ n: string }>(
      DB,
      `SELECT count(*)::text AS n FROM push_envois WHERE statut IN ('en_attente', 'en_cours')`,
    );
    expect(Number(ouverts[0].n)).toBe(0);

    //6. relance : rien à reprendre (anti-doublon)
    const relance = await traiterFilePush(envoyer);
    expect(relance.traites).toBe(0);
  });

  it("réclamation atomique : deux claimers sans verrou ne prennent jamais le même envoi", async () => {
    // remet les3 envois en file (simule deux Edge Functions SANS FOR UPDATE)
    await superQ(
      DB,
      `UPDATE push_envois SET statut = 'en_attente', revendique_le = NULL, envoye_le = NULL WHERE id = ANY($1)`,
      [envoiIds],
    );
    await superQ(DB, `DELETE FROM push_envois_destinataires`);

    const claim = async (): Promise<string[]> => {
      const pris: string[] = [];
      for (const id of envoiIds) {
        const r = await superQ<{ id: string }>(
          DB,
          `UPDATE push_envois
              SET statut = 'en_cours', revendique_le = now()
            WHERE id = $1 AND statut = 'en_attente'
            RETURNING id`,
          [id],
        );
        if (r.length > 0) pris.push(r[0].id);
        await sleep(5);
      }
      return pris;
    };

    const [c1, c2] = await Promise.all([claim(), claim()]);
    // chaque envoi réclamé une seule fois au total
    expect(c1.length + c2.length).toBe(3);
    expect(new Set([...c1, ...c2]).size).toBe(3);
  });

  it("lease : un envoi 'en_cours' abandonné est remis en file après10 min", async () => {
    // envoi bloqué en 'en_cours' depuis11 minutes (crash simulé)
    await superQ(
      DB,
      `UPDATE push_envois
          SET statut = 'en_cours', revendique_le = now() - interval '11 minutes'
        WHERE id = $1`,
      [envoiIds[0]],
    );
    await superQ(
      DB,
      `UPDATE push_envois SET statut = 'en_cours', revendique_le = now() WHERE id = ANY($1)`,
      [envoiIds.slice(1)],
    );

    const compte = new Map<string, number>();
    const envoyer = async (
      ab: { endpoint: string },
      msg: { data: { message_id: string } },
    ): Promise<ResultatEnvoi> => {
      const cle = `${msg.data.message_id}|${ab.endpoint}`;
      compte.set(cle, (compte.get(cle) ?? 0) + 1);
      return { ok: true };
    };

    // le slot horaire est déjà consommé (revendiqué plus haut) : le
    // traitement doit clore l'envoi sans renvoyer (fréquence atomique).
    const r = await traiterFilePush(envoyer);
    expect(r.traites).toBe(1); // seul l'envoi à échéance lease est repris
    for (const [, n] of compte) expect(n).toBe(1); // jamais deux fois

    const etat = await superQ<{ statut: string }>(
      DB,
      `SELECT statut FROM push_envois WHERE id = $1`,
      [envoiIds[0]],
    );
    expect(etat[0].statut).toBe("envoye");
  });
});
