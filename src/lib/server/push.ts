// =====================================================================
// Processeur de la file push (module6) :
//   · traiterFilePush() : prend les envois « en_attente », sélectionne
//     les destinataires (logique partagée), applique la fréquence,
//     envoie (mock ou Web Push réel), purge les endpoints410/404,
//     journalise chaque destinataire dans push_envois_destinataires.
//   · RÉSERVATION PAR COUPLE (revue v2, point2) : chaque couple
//     (envoi, abonné) est INSERTé en base (statut 'reserve') et COMMITÉ
//     AVANT l'envoi, hors transaction — une panne en cours de lot ne
//     peut plus effacer les couples déjà servis, et une réservation
//     existante n'est JAMAIS renvoyée automatiquement.
//   · Aucun doublon : réclamation atomique 'en_attente'→'en_cours'
//     (marche avec l'Edge Function en parallèle) + lease10 min sur
//     'en_cours'. Déclencheur UNIQUE : appel applicatif après INSERT
//     (aucun trigger PostgreSQL sur push_envois).
// =====================================================================
import { selectionnerDestinataires, construireMessage, type EmissionPush } from "../../../shared/logique-push";
import { avecRole } from "./db";

export type ResultatEnvoi = { ok: true } | { ok: false; purge: boolean; erreur: string };

export type Envoi = {
  id: string;
  message_id: string;
  rubrique: string | null;
  titre: string;
  chapo_140: string;
  lien: string;
  urgent: boolean;
};

/** Simulateur (PUSH_SEND_MODE=mock) : «410 » purge, « echec » échoue. */
export function simulateurMock(abonnement: { endpoint: string }): ResultatEnvoi {
  if (abonnement.endpoint.includes("410")) {
    return { ok: false, purge: true, erreur: "Gone (410)" };
  }
  if (abonnement.endpoint.includes("echec")) {
    return { ok: false, purge: false, erreur: "Échec simulé" };
  }
  return { ok: true };
}

/** Envoi réel via web-push (VAPID) — réservé au serveur. */
export async function envoyerWebPush(
  abonnement: { endpoint: string; p256dh: string; auth: string },
  message: { titre: string; corps: string; data: { message_id: string; url: string } },
): Promise<ResultatEnvoi> {
  try {
    const webpush = await import("web-push");
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!publicKey || !privateKey) {
      return { ok: false, purge: false, erreur: "VAPID non configuré" };
    }
    const vapid = {
      subject: process.env.VAPID_SUBJECT ?? "mailto:admin@destinees30.net",
      publicKey,
      privateKey,
    };
    await webpush.sendNotification(
      {
        endpoint: abonnement.endpoint,
        keys: { p256dh: abonnement.p256dh, auth: abonnement.auth },
      },
      JSON.stringify({ title: message.titre, body: message.corps, data: message.data }),
      { vapidDetails: vapid },
    );
    return { ok: true };
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    if (code === 404 || code === 410) {
      return { ok: false, purge: true, erreur: `Endpoint expiré (${code})` };
    }
    return { ok: false, purge: false, erreur: (e as Error).message.slice(0, 500) };
  }
}

function envoyerSelonMode(): (
  abonnement: { endpoint: string; p256dh: string; auth: string },
  msg: ReturnType<typeof construireMessage>,
) => Promise<ResultatEnvoi> {
  if (process.env.PUSH_SEND_MODE === "web-push") {
    return (ab, msg) => envoyerWebPush(ab, msg);
  }
  return async (ab) => simulateurMock(ab);
}

export type StatsFile = {
  traites: number;
  destinaires: number;
  ignores: number;
  purges: number;
  echecs: number;
};

/** Une transaction courte engagée sous service_role (commit explicite). */
function service<T>(fn: (c: import("pg").PoolClient) => Promise<T>): Promise<T> {
  return avecRole({ role: "service_role" }, fn);
}

/**
 * Traite tous les envois « en_attente » (appelé par /api/push/envoyer,
 * /api/cron/push, ou l'Edge Function en prod).
 *
 * Chaque étape vit dans SA propre transaction : la réservation du couple
 * (envoi, abonné) est committée avant que web-push ne parte, puis le
 * statut final est validé dans une transaction suivante. Un crash entre
 * les deux laisse la réservation en 'reserve' — qui ne sera jamais
 * renvoyée automatiquement (anti-doublon absolu, revue v2 point2).
 */
export async function traiterFilePush(
  envoyer: ReturnType<typeof envoyerSelonMode> = envoyerSelonMode(),
): Promise<StatsFile> {
  const stats: StatsFile = { traites: 0, destinaires: 0, ignores: 0, purges: 0, echecs: 0 };

  // Lease engagée : un envoi 'en_cours' abandonné (crash) repasse en file.
  await service((c) => c.query(`SELECT remettre_en_file_envois()`));

  const envois = await service((c) =>
    c.query<Envoi>(
      `SELECT id, message_id, rubrique, titre, chapo_140, lien, urgent
         FROM push_envois
        WHERE statut = 'en_attente'
        ORDER BY cree_le`,
    ),
  );

  for (const envoi of envois.rows) {
    // RÉCLAMATION ATOMIQUE engagée : même si l'Edge Function tourne en
    // parallèle, un seul processus passe 'en_attente' → 'en_cours'.
    const claim = await service((c) =>
      c.query(
        `UPDATE push_envois
            SET statut = 'en_cours', revendique_le = now()
          WHERE id = $1 AND statut = 'en_attente'`,
        [envoi.id],
      ),
    );
    if (claim.rowCount !== 1) continue; // déjà pris par un autre déclencheur
    stats.traites += 1;

    const abonnes = await service((c) =>
      c.query<{
        id: string;
        endpoint: string;
        p256dh: string;
        auth: string;
        rubriques: string[];
        urgent: boolean;
        dernier_envoi_le: Date | null;
      }>(
        `SELECT id, endpoint, p256dh, auth, rubriques, urgent, dernier_envoi_le
           FROM push_subscriptions
          WHERE actif`,
      ),
    );

    const emission: EmissionPush = {
      rubrique: envoi.rubrique,
      urgent: envoi.urgent,
      titre: envoi.titre,
      chapo_140: envoi.chapo_140,
      lien: envoi.lien,
      message_id: envoi.message_id,
    };
    const message = construireMessage(emission);
    const decisions = selectionnerDestinataires(abonnes.rows, emission);
    let envoyes = 0;

    /** Valide (commit) le statut final du couple réservé. */
    const finaliser = (abonnementId: string, statut: string, erreur: string | null) =>
      service((c) =>
        c.query(
          `UPDATE push_envois_destinataires
              SET statut = $3, erreur = $4
            WHERE envoi_id = $1 AND subscription_id = $2 AND statut = 'reserve'`,
          [envoi.id, abonnementId, statut, erreur],
        ),
      );

    for (const { abonnement, statut } of decisions) {
      if (statut !== "envoye") {
        stats.ignores += 1;
        await service((c) =>
          c.query(
            `INSERT INTO push_envois_destinataires (envoi_id, subscription_id, statut)
             VALUES ($1, $2, $3)
             ON CONFLICT DO NOTHING`,
            [envoi.id, abonnement.id, statut],
          ),
        );
        continue;
      }

      // RÉSERVATION COMMITÉE AVANT L'ENVOI (revue v2, point2) : le
      // couple (envoi, abonné) est engagé en base, puis l'envoi part
      // hors transaction. Une réservation existante n'est JAMAIS
      // renvoyée automatiquement (ON CONFLICT → couple sauté).
      const reserve = await service((c) =>
        c.query(
          `INSERT INTO push_envois_destinataires (envoi_id, subscription_id, statut)
           VALUES ($1, $2, 'reserve')
           ON CONFLICT DO NOTHING
           RETURNING subscription_id`,
          [envoi.id, abonnement.id],
        ),
      );
      if (reserve.rowCount !== 1) continue; // déjà réservé ou servi

      // Fréquence ATOMIQUE (≤1 envoi/heure, sauf Urgent) : la place
      // horaire se RÉCLAME en base avant l'envoi — deux déclencheurs
      // concurrents ne peuvent pas tous les deux l'obtenir.
      if (!emission.urgent) {
        const slot = await service((c) =>
          c.query(
            `UPDATE push_subscriptions
                SET dernier_envoi_le = now()
              WHERE id = $1
                AND (dernier_envoi_le IS NULL OR dernier_envoi_le <= now() - interval '1 hour')
              RETURNING id`,
            [abonnement.id],
          ),
        );
        if (slot.rowCount !== 1) {
          stats.ignores += 1;
          await finaliser(abonnement.id, "ignore_frequent", null);
          continue;
        }
      }

      const r = await envoyer(abonnement, message); // HORS transaction
      if (r.ok) {
        envoyes += 1;
        stats.destinaires += 1;
        await finaliser(abonnement.id, "envoye", null);
        if (emission.urgent) {
          // Urgent bypass la fréquence mais horodate quand même.
          await service((c) =>
            c.query(`UPDATE push_subscriptions SET dernier_envoi_le = now() WHERE id = $1`, [
              abonnement.id,
            ]),
          );
        }
      } else if (r.purge) {
        stats.purges += 1;
        await finaliser(abonnement.id, "expire", r.erreur);
        await service((c) =>
          c.query(`UPDATE push_subscriptions SET actif = false WHERE id = $1`, [abonnement.id]),
        );
      } else {
        stats.echecs += 1;
        await finaliser(abonnement.id, "echec", r.erreur);
      }
    }

    await service((c) =>
      c.query(
        `UPDATE push_envois
            SET statut = 'envoye', envoye_le = now(), destinataires = $2
          WHERE id = $1 AND statut = 'en_cours'`,
        [envoi.id, envoyes],
      ),
    );
  }

  return stats;
}
