// =====================================================================
// REVUE v2 — point2 : chaque couple (envoi, abonné) est RÉSERVÉ et
// VALIDÉ (commité) AVANT l'envoi. Une panne en cours de lot ne doit :
//   · PAS effacer les couples déjà servis (rollback de la transaction
//     unique → le lot entier recommençait → double envoi),
//   · JAMAIS renvoyer automatiquement une réservation existante.
// Le déclencheur reste UNIQUE (aucun trigger PostgreSQL sur
// push_envois — assertion incluse).
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { superQ } from "../helpers/db";
import { traiterFilePush, type ResultatEnvoi } from "../../src/lib/server/push";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";
process.env.PUSH_SEND_MODE = "mock";

const DB = "destinees30_test";

async function insererEnvoi(): Promise<string> {
  const rows = await superQ<{ id: string }>(
    DB,
    `INSERT INTO push_envois (rubrique, titre, chapo_140, lien, urgent, statut)
     VALUES ('politique', 'Notification réservation', 'Chapô de test réservation couple.', 'https://destinees30.net/article/reservation', false, 'en_attente')
     RETURNING id`,
  );
  return rows[0].id;
}

describe("Push — réservation/commit par couple avant envoi (revue v2, point2)", () => {
  beforeAll(async () => {
    await superQ(DB, `DELETE FROM push_envois_destinataires`);
    await superQ(DB, `DELETE FROM push_envois`);
    await superQ(DB, `DELETE FROM push_subscriptions`);
    for (let i = 0; i < 2; i++) {
      await superQ(
        DB,
        `INSERT INTO push_subscriptions (endpoint, p256dh, auth, rubriques, urgent, actif)
         VALUES ($1, 'cle-p256dh', 'cle-auth', ARRAY['politique'], false, true)`,
        [`https://push.example.com/reserve-${i}-${Date.now()}`],
      );
    }
  });

  it("aucun trigger PostgreSQL sur push_envois : déclencheur unique = appel applicatif", async () => {
    const lignes = await superQ<{ n: string }>(
      DB,
      `SELECT count(*)::text AS n FROM pg_trigger
        WHERE tgrelid = 'public.push_envois'::regclass AND NOT tgisinternal`,
    );
    expect(Number(lignes[0].n)).toBe(0);
  });

  it("panne en cours de lot : les couples déjà validés restent commités et ne sont jamais renvoyés", async () => {
    const envoiId = await insererEnvoi();

    // Panne simulée : le1er abonné part, le2e fait échouer le lot.
    let appels = 0;
    const envoyerCrash = async (): Promise<ResultatEnvoi> => {
      appels += 1;
      if (appels === 1) return { ok: true };
      throw new Error("panne réseau simulée");
    };
    await expect(traiterFilePush(envoyerCrash)).rejects.toThrow("panne réseau simulée");

    // APRÈS PANNE : le couple (envoi, abonné1) est VALIDÉ en base —
    // la transaction unique ne doit plus tout effacer.
    const apresPanne = await superQ<{ statut: string }>(
      DB,
      `SELECT d.statut FROM push_envois_destinataires d WHERE d.envoi_id = $1 ORDER BY d.statut`,
      [envoiId],
    );
    expect(apresPanne.length).toBe(2); // reserve (ab2) + envoye (ab1) : commités
    expect(apresPanne.map((r) => r.statut).sort()).toEqual(["envoye", "reserve"]);

    // Reprise (lease) : AUCUN nouvel envoi — le couple servi est clos,
    // la réservation « reserve » ne doit jamais être renvoyée auto.
    await superQ(DB, `UPDATE push_envois SET statut = 'en_attente' WHERE id = $1`, [envoiId]);
    const comptes2: Record<string, number> = {};
    const envoyer2 = async (ab: { endpoint: string }): Promise<ResultatEnvoi> => {
      comptes2[ab.endpoint] = (comptes2[ab.endpoint] ?? 0) + 1;
      return { ok: true };
    };
    await traiterFilePush(envoyer2);
    expect(Object.values(comptes2).reduce((a, b) => a + b, 0)).toBe(0); // zéro renvoi

    // L'envoi est clos et les statuts finaux sont stables.
    const etat = await superQ<{ statut: string; destinataires: string }>(
      DB,
      `SELECT statut, destinataires::text FROM push_envois WHERE id = $1`,
      [envoiId],
    );
    expect(etat[0].statut).toBe("envoye");
    const finals = await superQ<{ statut: string }>(
      DB,
      `SELECT statut FROM push_envois_destinataires WHERE envoi_id = $1 ORDER BY statut`,
      [envoiId],
    );
    expect(finals.map((r) => r.statut).sort()).toEqual(["envoye", "reserve"]);
  });

  it("réservation existante (« reserve ») : jamais renvoyée automatiquement", async () => {
    const envoiId = await insererEnvoi();
    const sub = await superQ<{ id: string }>(
      DB,
      `SELECT id FROM push_subscriptions ORDER BY cree_le LIMIT 1`,
    );
    // Réservation posée par un lot interrompu (pas d'envoi finalisé).
    await superQ(
      DB,
      `INSERT INTO push_envois_destinataires (envoi_id, subscription_id, statut)
       VALUES ($1, $2, 'reserve')`,
      [envoiId, sub[0].id],
    );

    const comptes3: Record<string, number> = {};
    const envoyer3 = async (ab: { endpoint: string }): Promise<ResultatEnvoi> => {
      comptes3[ab.endpoint] = (comptes3[ab.endpoint] ?? 0) + 1;
      return { ok: true };
    };
    await traiterFilePush(envoyer3);
    expect(Object.values(comptes3).reduce((a, b) => a + b, 0)).toBe(0);

    // La réservation existe toujours (jamais réécrite en envoye sans envoi).
    const ligne = await superQ<{ statut: string }>(
      DB,
      `SELECT statut FROM push_envois_destinataires WHERE envoi_id = $1 AND subscription_id = $2`,
      [envoiId, sub[0].id],
    );
    expect(ligne[0].statut).toBe("reserve");
    // L'envoi est clos (rien d'autre à traiter).
    const etat = await superQ<{ statut: string }>(DB, `SELECT statut FROM push_envois WHERE id = $1`, [
      envoiId,
    ]);
    expect(etat[0].statut).toBe("envoye");
  });
});
