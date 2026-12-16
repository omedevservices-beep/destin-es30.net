// =====================================================================
// INTÉGRATION API — module5 « Commentaires » :
//   · GET : seuls les approuvés sont rendus au public
//   · POST : lecteur connecté, pré-modération par rubrique, anti-spam
//   · signaler : lecteur connecté, quota,3 → file de modération
//   · PATCH : modération réservée aux modérateurs (motif si refus)
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { GET as listeGET, POST as creationPOST } from "../../src/app/api/comments/route";
import { POST as signalerPOST } from "../../src/app/api/comments/[id]/signaler/route";
import { PATCH as modererPATCH } from "../../src/app/api/comments/[id]/route";
import { superQ } from "../helpers/db";
import { creerCast, type Cast } from "../helpers/fixtures";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";

const DB = "destinees30_test";

async function jeton(sub: string): Promise<string> {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode("test-jwt-secret-api"));
}

function requete(methode: string, url: string, opts: { token?: string; corps?: unknown; ip?: string } = {}): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  if (opts.ip) headers.set("x-forwarded-for", opts.ip);
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

describe("API /api/comments", () => {
  let cast: Cast;
  let tokLecteur: string;
  let tokJ1: string;
  let tokMod: string;
  let articleLibre: string; // politique : publication immédiate
  let articlePreMod: string; // culture : pré-modération

  beforeAll(async () => {
    cast = await creerCast(DB);
    [tokLecteur, tokJ1, tokMod] = await Promise.all([
      jeton(cast.lecteur.id),
      jeton(cast.j1.id),
      jeton(cast.mod.id),
    ]);

    const libres = await superQ<{ slug: string }>(
      DB,
      `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut, publie_le)
       SELECT $2, 'Article commentaires libres',
              'Chapô de test suffisamment long pour satisfaire les contraintes.', '{}'::jsonb,
              r.id, $1, 'publie', now() - interval '1 hour'
       FROM rubriques r WHERE r.slug = 'politique' RETURNING slug`,
      [cast.j1.id, `cmt-libre-${Date.now()}`],
    );
    articleLibre = libres[0].slug;

    const premod = await superQ<{ slug: string }>(
      DB,
      `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut, publie_le)
       SELECT $2, 'Article commentaires prémodérés',
              'Chapô de test suffisamment long pour satisfaire les contraintes.', '{}'::jsonb,
              r.id, $1, 'publie', now() - interval '1 hour'
       FROM rubriques r WHERE r.slug = 'culture' RETURNING slug`,
      [cast.j1.id, `cmt-premod-${Date.now()}`],
    );
    articlePreMod = premod[0].slug;

    // active la pré-modération sur la rubrique culture
    await superQ(DB, `UPDATE rubriques SET pre_moderation = true WHERE slug = 'culture'`);
  });

  it("GET : le public ne voit que les commentaires approuvés", async () => {
    // un approuvé + un en attente (rubrique pré-modérée)
    const approuve = (
      await superQ<{ id: string }>(
        DB,
        `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
         VALUES ((SELECT id FROM articles WHERE slug = $1), $2, 'Commentaire approuvé public.', 'approuve')
         RETURNING id`,
        [articleLibre, cast.lecteur.id],
      )
    )[0].id;
    const attente = (
      await superQ<{ id: string }>(
        DB,
        `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
         VALUES ((SELECT id FROM articles WHERE slug = $1), $2, 'Commentaire en attente secret.', 'en_attente')
         RETURNING id`,
        [articlePreMod, cast.lecteur.id],
      )
    )[0].id;

    const rep = await listeGET(requete("GET", `/api/comments?article=${articleLibre}`));
    expect(rep.status).toBe(200);
    const data = await rep.json();
    const ids: string[] = data.commentaires.map((c: { id: string }) => c.id);
    expect(ids).toContain(approuve);
    expect(ids).not.toContain(attente);
    expect(data.commentaires.every((c: { statut: string }) => c.statut === "approuve")).toBe(true);
  });

  it("GET : slug absent →400, article inconnu →404", async () => {
    expect((await listeGET(requete("GET", "/api/comments"))).status).toBe(400);
    expect(
      (await listeGET(requete("GET", "/api/comments?article=article-inexistant-xyz"))).status,
    ).toBe(404);
  });

  it("POST anonyme →401 ; contenu trop court →400", async () => {
    const anon = await creationPOST(
      requete("POST", "/api/comments", { corps: { article: articleLibre, contenu: "Bonjour tout le monde." } }),
    );
    expect(anon.status).toBe(401);

    const court = await creationPOST(
      requete("POST", "/api/comments", {
        token: tokLecteur,
        corps: { article: articleLibre, contenu: "x" },
        ip: "ip-cmt-court",
      }),
    );
    expect(court.status).toBe(400);
  });

  it("rubrique SANS pré-modération : publication immédiate", async () => {
    const rep = await creationPOST(
      requete("POST", "/api/comments", {
        token: tokLecteur,
        corps: { article: articleLibre, contenu: "Article très intéressant, merci à la rédaction." },
        ip: "ip-cmt-libre-1",
      }),
    );
    expect(rep.status).toBe(201);
    const { commentaire } = await rep.json();
    expect(commentaire.statut).toBe("approuve");
  });

  it("rubrique AVEC pré-modération : statut en_attente, invisible du public", async () => {
    const rep = await creationPOST(
      requete("POST", "/api/comments", {
        token: tokLecteur,
        corps: { article: articlePreMod, contenu: "Mon commentaire culture doit être modéré d'abord." },
        ip: "ip-cmt-premod-1",
      }),
    );
    expect(rep.status).toBe(201);
    const { commentaire } = await rep.json();
    expect(commentaire.statut).toBe("en_attente");

    const liste = await listeGET(requete("GET", `/api/comments?article=${articlePreMod}`));
    const ids = (await liste.json()).commentaires.map((c: { id: string }) => c.id);
    expect(ids).not.toContain(commentaire.id);
  });

  it("article brouillon indisponible →400", async () => {
    const brouillon = (
      await superQ<{ slug: string }>(
        DB,
        `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut)
         SELECT 'cmt-brouillon-${Date.now()}', 'Brouillon commentaires',
                'Chapô de test suffisamment long pour satisfaire les contraintes.', '{}'::jsonb,
                r.id, $1, 'brouillon'
         FROM rubriques r WHERE r.slug = 'politique' RETURNING slug`,
        [cast.j1.id],
      )
    )[0].slug;

    const rep = await creationPOST(
      requete("POST", "/api/comments", {
        token: tokLecteur,
        corps: { article: brouillon, contenu: "Commentaire sur un brouillon." },
        ip: "ip-cmt-brouillon",
      }),
    );
    expect(rep.status).toBe(400);
    expect((await rep.json()).erreur).toContain("indisponible");
  });

  it("anti-spam :10 commentaires /10 min puis429", async () => {
    const ip = `ip-cmt-freq-${Date.now()}`;
    for (let i = 1; i <= 10; i++) {
      const r = await creationPOST(
        requete("POST", "/api/comments", {
          token: tokLecteur,
          corps: { article: articleLibre, contenu: `Message de fréquence numéro ${i} pour le test.` },
          ip,
        }),
      );
      expect(r.status).toBe(201);
    }
    const onzieme = await creationPOST(
      requete("POST", "/api/comments", {
        token: tokLecteur,
        corps: { article: articleLibre, contenu: "Onzième message trop rapide." },
        ip,
      }),
    );
    expect(onzieme.status).toBe(429);
  });

  it("signalement : connexion requise,3 signalements → signalé, quota IP", async () => {
    // création d'un commentaire approuvé à signaler
    const cible = (
      await superQ<{ id: string }>(
        DB,
        `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
         VALUES ((SELECT id FROM articles WHERE slug = $1), $2, 'Commentaire à signaler publiquement.', 'approuve')
         RETURNING id`,
        [articleLibre, cast.j1.id],
      )
    )[0].id;

    // anonyme refusé
    const anon = await signalerPOST(
     requete("POST", `/api/comments/${cible}/signaler`, { corps: {} }),
      { params: Promise.resolve({ id: cible }) },
    );
    expect(anon.status).toBe(401);

    //3 lecteurs distincts signalent → statut « signale »
    for (const [tok, ip] of [
      [tokLecteur, "ip-sig-1"],
      [tokJ1, "ip-sig-2"],
      [tokMod, "ip-sig-3"],
    ] as const) {
      const r = await signalerPOST(
        requete("POST", `/api/comments/${cible}/signaler`, { token: tok, corps: {}, ip }),
        { params: Promise.resolve({ id: cible }) },
      );
      expect(r.status).toBe(200);
    }
    const etat = await superQ<{ statut: string; signalements: number }>(
      DB,
      `SELECT statut, signalements FROM commentaires WHERE id = $1`,
      [cible],
    );
    expect(etat[0].statut).toBe("signale");
    expect(etat[0].signalements).toBe(3);

    // quota :10 signalements /10 min par IP sur10 commentaires distincts
    const ipQuota = `ip-sig-quota-${Date.now()}`;
    const cibles: string[] = [];
    for (let i = 0; i < 10; i++) {
      cibles.push(
        (
          await superQ<{ id: string }>(
            DB,
            `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
             VALUES ((SELECT id FROM articles WHERE slug = $1), $2, $3, 'approuve') RETURNING id`,
            [articleLibre, cast.j1.id, `Commentaire quota numéro ${i} pour le test.`],
          )
        )[0].id,
      );
    }
    for (const id of cibles) {
      const r = await signalerPOST(
        requete("POST", `/api/comments/${id}/signaler`, { token: tokLecteur, corps: {}, ip: ipQuota }),
        { params: Promise.resolve({ id }) },
      );
      expect(r.status).toBe(200);
    }
    const onzieme = await signalerPOST(
      requete("POST", `/api/comments/${cibles[0]}/signaler`, { token: tokLecteur, corps: {}, ip: ipQuota }),
      { params: Promise.resolve({ id: cibles[0] }) },
    );
    expect(onzieme.status).toBe(429);
  });

  it("modération : réservée aux modérateurs, motif exigé au refus", async () => {
    const cible = (
      await superQ<{ id: string }>(
        DB,
        `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
         VALUES ((SELECT id FROM articles WHERE slug = $1), $2, 'Commentaire à modérer publiquement.', 'en_attente')
         RETURNING id`,
        [articlePreMod, cast.lecteur.id],
      )
    )[0].id;

    // lecteur →403 (RLS/RPC DROIT)
    const lecteur = await modererPATCH(
      requete("PATCH", `/api/comments/${cible}`, { token: tokLecteur, corps: { action: "approuver" } }),
      { params: Promise.resolve({ id: cible }) },
    );
    expect(lecteur.status).toBe(403);

    // refuser sans motif →400 (Zod)
    const sansMotif = await modererPATCH(
      requete("PATCH", `/api/comments/${cible}`, { token: tokMod, corps: { action: "refuser" } }),
      { params: Promise.resolve({ id: cible }) },
    );
    expect(sansMotif.status).toBe(400);

    // approuver puis refuser avec motif
    const approuve = await modererPATCH(
      requete("PATCH", `/api/comments/${cible}`, { token: tokMod, corps: { action: "approuver" } }),
      { params: Promise.resolve({ id: cible }) },
    );
    expect(approuve.status).toBe(200);
    expect((await approuve.json()).commentaire.statut).toBe("approuve");

    const refuse = await modererPATCH(
      requete("PATCH", `/api/comments/${cible}`, {
        token: tokMod,
        corps: { action: "refuser", motif: "Hors charte de modération" },
      }),
      { params: Promise.resolve({ id: cible }) },
    );
    expect(refuse.status).toBe(200);
    const data = await refuse.json();
    expect(data.commentaire.statut).toBe("refuse");
    expect(data.commentaire.motif).toBe("Hors charte de modération");
  });
});
