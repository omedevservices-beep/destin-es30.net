// =====================================================================
// INTÉGRATION API — module6 « Push » :
//   · abonnement/désabonnement (Zod + quota, upsert RPC)
//   · clic : journal + redirection
//   · cron : traitement de la file (mock), fréquence, purge410,
//     anti-doublon, hygiène >60 j
// =====================================================================
import { ipDeTest } from "../helpers/fixtures";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as subscribePOST } from "../../src/app/api/push/subscribe/route";
import { POST as unsubscribePOST } from "../../src/app/api/push/unsubscribe/route";
import { GET as clicGET } from "../../src/app/api/push/clic/route";
import { POST as cronPOST } from "../../src/app/api/cron/push/route";
import { superQ } from "../helpers/db";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";
process.env.PUSH_SEND_MODE = "mock";
process.env.CRON_SECRET = "test-cron-secret";

const DB = "destinees30_test";
const SECRET = "test-cron-secret";

function requete(
  methode: string,
  url: string,
  opts: { token?: string; corps?: unknown; ip?: string; secret?: string } = {},
): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  if (opts.ip) headers.set("x-forwarded-for", ipDeTest(opts.ip));
  if (opts.secret) headers.set("x-cron-secret", opts.secret);
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

const cle = "BGEs3qJ0l3E0hX1k9m2p4r6t8v0x2z4a6c8e0g1i3k5m7o9q1s3u5w7y9b1d3f5h7j9l";
const authKey = "aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789";

function corpsAbonnement(endpoint: string, rubriques: string[] = ["politique"], urgent = false) {
  return { endpoint, p256dh: cle, auth: authKey, rubriques, urgent };
}

async function insererEnvoi(
  opts: { urgent?: boolean; rubrique?: string; statut?: string } = {},
): Promise<string> {
  const rows = await superQ<{ id: string }>(
    DB,
    `INSERT INTO push_envois (rubrique, titre, chapo_140, lien, urgent, statut)
     VALUES ($1, 'Titre test push', 'Chapô de test push pour la file.', 'https://destinees30.net/article/test-push', $2, $3)
     RETURNING id`,
    [opts.rubrique ?? "politique", opts.urgent ?? false, opts.statut ?? "en_attente"],
  );
  return rows[0].id;
}

describe("API push — abonnement", () => {
  it("abonnement anonyme valide →200, re-abonnement (upsert) →200", async () => {
    const endpoint = `https://push.example.com/abonnement-test-${Date.now()}`;
    const r1 = await subscribePOST(
      requete("POST", "/api/push/subscribe", { corps: corpsAbonnement(endpoint), ip: "ip-ab-1" }),
    );
    expect(r1.status).toBe(200);
    expect((await r1.json()).abonne).toBe(true);

    const r2 = await subscribePOST(
      requete("POST", "/api/push/subscribe", {
        corps: corpsAbonnement(endpoint, ["sport"], true),
        ip: "ip-ab-2",
      }),
    );
    expect(r2.status).toBe(200);

    const rows = await superQ<{ rubriques: string[]; urgent: boolean; actif: boolean }>(
      DB,
      `SELECT rubriques, urgent, actif FROM push_subscriptions WHERE endpoint = $1`,
      [endpoint],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].rubriques).toEqual(["sport"]);
    expect(rows[0].urgent).toBe(true);
  });

  it("corps invalide →400 ; quota10/10 min →429", async () => {
    const invalide = await subscribePOST(
      requete("POST", "/api/push/subscribe", { corps: { p256dh: cle, auth: authKey }, ip: "ip-ab-v" }),
    );
    expect(invalide.status).toBe(400);

    const ip = `ip-ab-q-${Date.now()}`;
    for (let i = 0; i < 10; i++) {
      const r = await subscribePOST(
        requete("POST", "/api/push/subscribe", {
          corps: corpsAbonnement(`https://push.example.com/quota-${i}-${Date.now()}`),
          ip,
        }),
      );
      expect(r.status).toBe(200);
    }
    const onzieme = await subscribePOST(
      requete("POST", "/api/push/subscribe", {
        corps: corpsAbonnement(`https://push.example.com/quota-onzieme-${Date.now()}`),
        ip,
      }),
    );
    expect(onzieme.status).toBe(429);
  });

  it("désabonnement en un clic (anonyme)", async () => {
    const endpoint = `https://push.example.com/desab-test-${Date.now()}`;
    await subscribePOST(
      requete("POST", "/api/push/subscribe", { corps: corpsAbonnement(endpoint), ip: "ip-un-1" }),
    );

    const r = await unsubscribePOST(
      requete("POST", "/api/push/unsubscribe", { corps: { endpoint }, ip: "ip-un-2" }),
    );
    expect(r.status).toBe(200);
    expect((await r.json()).desabonne).toBe(true);

    // seconde tentative : plus rien à supprimer
    const r2 = await unsubscribePOST(
      requete("POST", "/api/push/unsubscribe", { corps: { endpoint }, ip: "ip-un-3" }),
    );
    expect((await r2.json()).desabonne).toBe(false);
  });
});

describe("API push — clic + cron de la file", () => {
  // La table est partagée avec les tests de workflow (publier_article →
  // filer_push) : on repart d'une file vide pour des attentes déterministes.
  beforeAll(async () => {
    await superQ(DB, `DELETE FROM push_envois_destinataires`);
    await superQ(DB, `DELETE FROM push_envois`);
    await superQ(DB, `DELETE FROM push_subscriptions`);
  });

  it("clic : journalise puis redirige vers l'article", async () => {
    // envoi déjà traité : le clic ne dépend pas de la file
    const envoi = await insererEnvoi({ statut: "envoye" });
    const rep = await clicGET(
      requete("GET", `/api/push/clic?envoi=${envoi}`),
    );
    expect(rep.status).toBe(302);
    expect(rep.headers.get("location")).toContain("/article/");

    const rows = await superQ<{ clics: number }>(DB, `SELECT clics FROM push_envois WHERE id = $1`, [envoi]);
    expect(rows[0].clics).toBe(1);
    // le lien de l'envoi est ouvert sur CE site, quel que soit son domaine d'origine
    expect(new URL(rep.headers.get("location")!).origin).toBe("http://test.local");
  });

  it("clic : un lien extérieur en base ne redirige jamais hors du site", async () => {
    const piege = (
      await superQ<{ id: string }>(
        DB,
        `INSERT INTO push_envois (rubrique, titre, chapo_140, lien, urgent, statut)
         VALUES ('politique', 'Titre piégé', 'Chapô de test pour un lien extérieur.', 'https://evil.example/hameconnage', false, 'envoye')
         RETURNING id`,
      )
    )[0].id;
    const rep = await clicGET(requete("GET", `/api/push/clic?envoi=${piege}`));
    expect(rep.status).toBe(302);
    const location = new URL(rep.headers.get("location")!);
    expect(location.origin).toBe("http://test.local");
    expect(location.pathname).toBe("/hameconnage");

    // paramètres invalides →400
    expect((await clicGET(requete("GET", "/api/push/clic?envoi=pas-un-uuid"))).status).toBe(400);
  });

  it("cron : secret exigé", async () => {
    expect((await cronPOST(requete("POST", "/api/cron/push", { corps: {} }))).status).toBe(401);
    expect(
      (await cronPOST(requete("POST", "/api/cron/push", { corps: {}, secret: "mauvais" }))).status,
    ).toBe(401);
  });

  it("cron : traitement complet (envoi, fréquence, purge410, anti-doublon)", async () => {
    const t = Date.now();
    // abonnés : valide,410 (purge), autre rubrique, récemment envoyé
    const s1 = `https://push.example.com/ok-${t}`;
    const s2 = `https://push.example.com/410-${t}`;
    const s3 = `https://push.example.com/sport-${t}`;
    const s4 = `https://push.example.com/frequent-${t}`;
    for (const [ep, rub] of [
      [s1, ["politique"]],
      [s2, ["politique"]],
      [s3, ["sport"]],
      [s4, ["politique"]],
    ] as const) {
      const r = await subscribePOST(
        requete("POST", "/api/push/subscribe", { corps: corpsAbonnement(ep, [...rub]), ip: "ip-cron" }),
      );
      expect(r.status).toBe(200);
    }
    // s4 : dernier envoi il y a5 min (fréquence)
    await superQ(
      DB,
      `UPDATE push_subscriptions SET dernier_envoi_le = now() - interval '5 minutes' WHERE endpoint = $1`,
      [s4],
    );

    const envoi = await insererEnvoi({ rubrique: "politique" });

    const rep = await cronPOST(
      requete("POST", "/api/cron/push", { corps: { action: "traiter" }, secret: SECRET }),
    );
    expect(rep.status).toBe(200);
    const stats = await rep.json();
    expect(stats.traites).toBeGreaterThanOrEqual(1);
    expect(stats.destinaires).toBeGreaterThanOrEqual(1);
    expect(stats.purges).toBeGreaterThanOrEqual(1);

    // état de l'envoi + journal des destinataires
    const etat = await superQ<{ statut: string; destinataires: number; envoye_le: Date }>(
      DB,
      `SELECT statut, destinataires, envoye_le FROM push_envois WHERE id = $1`,
      [envoi],
    );
    expect(etat[0].statut).toBe("envoye");
    expect(etat[0].destinataires).toBeGreaterThanOrEqual(1);
    expect(etat[0].envoye_le).toBeTruthy();

    const journal = await superQ<{ subscription_id: string; statut: string }>(
      DB,
      `SELECT subscription_id, statut FROM push_envois_destinataires WHERE envoi_id = $1`,
      [envoi],
    );
    const statuts = journal.map((j) => j.statut);
    expect(statuts).toContain("envoye"); // s1
    expect(statuts).toContain("expire"); // s2 →410
    expect(statuts).toContain("ignore_frequent"); // s4
    expect(statuts).toContain("ignore_rubrique"); // s3 (sport)

    // s2 purgé (actif=false), s1 horodaté
    const subs = await superQ<{ endpoint: string; actif: boolean; dernier_envoi_le: Date | null }>(
      DB,
      `SELECT endpoint, actif, dernier_envoi_le FROM push_subscriptions WHERE endpoint = ANY($1)`,
      [[s1, s2]],
    );
    const parEp = Object.fromEntries(subs.map((s) => [s.endpoint, s]));
    expect(parEp[s1].actif).toBe(true);
    expect(parEp[s1].dernier_envoi_le).toBeTruthy();
    expect(parEp[s2].actif).toBe(false);

    // anti-doublon : un second traitement ne reprend rien
    const rep2 = await cronPOST(
      requete("POST", "/api/cron/push", { corps: { action: "traiter" }, secret: SECRET }),
    );
    expect((await rep2.json()).traites).toBe(0);
  });

  it("cron : l'article urgent bypass la fréquence", async () => {
    const t = Date.now();
    const s5 = `https://push.example.com/urgent-${t}`;
    await subscribePOST(
      requete("POST", "/api/push/subscribe", {
        corps: corpsAbonnement(s5, ["politique"], false),
        ip: "ip-urg",
      }),
    );
    await superQ(
      DB,
      `UPDATE push_subscriptions SET dernier_envoi_le = now() - interval '2 minutes' WHERE endpoint = $1`,
      [s5],
    );
    const envoiUrgent = await insererEnvoi({ urgent: true, rubrique: "politique" });

    const rep = await cronPOST(
      requete("POST", "/api/cron/push", { corps: { action: "traiter" }, secret: SECRET }),
    );
    expect(rep.status).toBe(200);

    const journal = await superQ<{ statut: string }>(
      DB,
      `SELECT d.statut FROM push_envois_destinataires d
         JOIN push_subscriptions s ON s.id = d.subscription_id
        WHERE d.envoi_id = $1 AND s.endpoint = $2`,
      [envoiUrgent, s5],
    );
    expect(journal).toHaveLength(1);
    expect(journal[0].statut).toBe("envoye");
  });

  it("cron : hygiène — purge les abonnements inactifs depuis >60 j", async () => {
    const vieux = `https://push.example.com/vieux-${Date.now()}`;
    await subscribePOST(
      requete("POST", "/api/push/subscribe", { corps: corpsAbonnement(vieux), ip: "ip-hyg" }),
    );
    await superQ(
      DB,
      `UPDATE push_subscriptions
          SET cree_le = now() - interval '90 days', dernier_acces_le = NULL
        WHERE endpoint = $1`,
      [vieux],
    );

    const rep = await cronPOST(
      requete("POST", "/api/cron/push", { corps: { action: "hygiene" }, secret: SECRET }),
    );
    expect(rep.status).toBe(200);
    expect((await rep.json()).purges).toBeGreaterThanOrEqual(1);

    const reste = await superQ(DB, `SELECT 1 AS x FROM push_subscriptions WHERE endpoint = $1`, [vieux]);
    expect(reste).toHaveLength(0);
  });
});
