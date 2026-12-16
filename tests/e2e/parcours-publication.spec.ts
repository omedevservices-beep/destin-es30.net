// =====================================================================
// E2E — parcours publication → push (critère DoD) :
//   brouillon → relecture → publication → push_envois en_attente →
//   abonnement push → cron de la file → destinataire journalisé.
// Exercé sur le VRAI serveur Next (webServer Playwright, port3100)
// avec la vraie base E2E : c'est la chaîne complète, HTTP + RLS.
// =====================================================================
import { expect, test } from "@playwright/test";
import { SignJWT } from "jose";
import { Client } from "pg";

const JWT_SECRET = "test-secret-e2e-0123456789abcdef0123456789abcdef";
const DB = "destinees30_e2e";

async function jeton(sub: string): Promise<string> {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(JWT_SECRET));
}

function bdd(): Client {
  return new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: DB });
}

async function profils(): Promise<{ dg: string; j1: string }> {
  const c = bdd();
  await c.connect();
  try {
    const r = await c.query<{ id: string; email: string }>(`SELECT id, email FROM profiles`);
    const parEmail = Object.fromEntries(r.rows.map((x) => [x.email, x.id]));
    return { dg: parEmail["dg@test.local"], j1: parEmail["j1@test.local"] };
  } finally {
    await c.end();
  }
}

test("brouillon → relecture → publication → push", async ({ request }) => {
  const { dg, j1 } = await profils();
  const tokJ1 = await jeton(j1);
  const tokDG = await jeton(dg);

  //1. création du brouillon (journaliste)
  const creation = await request.post("/api/articles", {
    headers: { authorization: `Bearer ${tokJ1}` },
    data: {
      titre: "Parcours E2E publication et push",
      chapo: "Chapô du parcours E2E validant la chaîne complète de publication.",
      contenu: { type: "doc", content: [{ type: "paragraph" }] },
      rubrique: "politique",
      urgent: false,
    },
  });
  expect(creation.status()).toBe(201);
  const slug = (await creation.json()).article.slug as string;

  // le brouillon n'est PAS visible publiquement
  expect((await request.get(`/api/articles/${slug}`)).status()).toBe(404);

  //2. soumission en relecture
  const soumis = await request.post(`/api/articles/${slug}/workflow`, {
    headers: { authorization: `Bearer ${tokJ1}` },
    data: { action: "soumettre" },
  });
  expect(soumis.status()).toBe(200);
  expect((await soumis.json()).article.statut).toBe("en_relecture");

  // un journaliste ne publie pas
  const refuse = await request.post(`/api/articles/${slug}/workflow`, {
    headers: { authorization: `Bearer ${tokJ1}` },
    data: { action: "publier" },
  });
  expect(refuse.status()).toBe(403);

  //3. publication (direction)
  const publie = await request.post(`/api/articles/${slug}/workflow`, {
    headers: { authorization: `Bearer ${tokDG}` },
    data: { action: "publier" },
  });
  expect(publie.status()).toBe(200);
  expect((await publie.json()).article.statut).toBe("publie");

  // l'article est visible publiquement
  const publique = await request.get(`/api/articles/${slug}`);
  expect(publique.status()).toBe(200);

  //4. la publication a créé un envoi push en attente (anti-doublon)
  const c = bdd();
  await c.connect();
  try {
    const envois = await c.query<{ id: string; statut: string; message_id: string; lien: string }>(
      `SELECT e.id, e.statut, e.message_id, e.lien
         FROM push_envois e JOIN articles a ON a.id = e.article_id
        WHERE a.slug = $1`,
      [slug],
    );
    expect(envois.rows).toHaveLength(1);
    expect(envois.rows[0].statut).toBe("en_attente");
    expect(envois.rows[0].message_id).toBeTruthy();
    expect(envois.rows[0].lien).toContain(slug);

    //5. abonnement push d'un lecteur (rubrique suivie)
    const endpoint = `https://push.e2e.example/parcours-${Date.now()}`;
    const abo = await request.post("/api/push/subscribe", {
      data: { endpoint, p256dh: "cle-p256dh-e2e-suffisante", auth: "cle-auth-e2e-suffisante", rubriques: ["politique"], urgent: false },
    });
    expect(abo.status()).toBe(200);

    //6. cron secret → traitement de la file
    const cron = await request.post("/api/cron/push", {
      headers: { "x-cron-secret": process.env.CRON_SECRET ?? "cron-secret-e2e" },
      data: { action: "traiter" },
    });
    expect(cron.status()).toBe(200);
    const stats = await cron.json();
    expect(stats.traites).toBeGreaterThanOrEqual(1);
    expect(stats.destinaires).toBeGreaterThanOrEqual(1);

    //7. l'envoi est clos et le destinataire journalisé « envoye »
    const apres = await c.query<{ statut: string; destinataires: number }>(
      `SELECT statut, destinataires FROM push_envois WHERE id = $1`,
      [envois.rows[0].id],
    );
    expect(apres.rows[0].statut).toBe("envoye");
    expect(apres.rows[0].destinataires).toBeGreaterThanOrEqual(1);

    const journal = await c.query<{ statut: string }>(
      `SELECT d.statut FROM push_envois_destinataires d
         JOIN push_subscriptions s ON s.id = d.subscription_id
        WHERE d.envoi_id = $1 AND s.endpoint = $2`,
      [envois.rows[0].id, endpoint],
    );
    expect(journal.rows).toHaveLength(1);
    expect(journal.rows[0].statut).toBe("envoye");

    //8. le RSS publie l'article
    const rss = await request.get("/rss.xml");
    expect(rss.status()).toBe(200);
    expect(await rss.text()).toContain("Parcours E2E publication et push");
  } finally {
    await c.end();
  }
});
