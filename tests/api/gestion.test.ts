// =====================================================================
// INTÉGRATION API — gestion + modération + contact + push admin :
//   · GET /api/users (direction seul)
//   · bannissement : POST /api/comments/[id]/bannir (modérateur+,
//     motif exigé) + levée via PATCH /api/users/[id] debannir (DG)
//   · GET /api/comments?statut= (modération) : JWT + modérateur+,
//     lecteur/anon →401/403
//   · POST /api/contact : dépôt réel + honeypot sans écriture
//   · push admin : GET envois + POST envoyer (direction)
// =====================================================================
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { GET as usersGET } from "../../src/app/api/users/route";
import { PATCH as userPATCH } from "../../src/app/api/users/[id]/route";
import { POST as bannirPOST } from "../../src/app/api/comments/[id]/bannir/route";
import { GET as commentsGET } from "../../src/app/api/comments/route";
import { POST as contactPOST } from "../../src/app/api/contact/route";
import { GET as envoisGET } from "../../src/app/api/push/envois/route";
import { POST as envoyerPOST } from "../../src/app/api/push/envoyer/route";
import { superQ } from "../helpers/db";
import { creerCast, slugUnique, type Cast } from "../helpers/fixtures";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";
process.env.AUTH_MODE = "local";

const DB = "destinees30_test";

async function jeton(sub: string): Promise<string> {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode("test-jwt-secret-api"));
}

function requete(methode: string, url: string, opts: { token?: string; corps?: unknown } = {}): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

describe("API comptes — liste (direction)", () => {
  let cast: Cast;
  let tokDG: string;
  let tokJ1: string;
  let tokLec: string;

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokDG = await jeton(cast.dg.id);
    tokJ1 = await jeton(cast.j1.id);
    tokLec = await jeton(cast.lecteur.id);
  });

  it("direction →200 avec la liste ; journaliste →403 ; anonyme →401", async () => {
    const ok = await usersGET(requete("GET", "/api/users", { token: tokDG }));
    expect(ok.status).toBe(200);
    const corps = await ok.json();
    expect(Array.isArray(corps.users)).toBe(true);
    expect(corps.users.length).toBeGreaterThanOrEqual(8);
    expect(corps.users[0]).toHaveProperty("role");

    expect((await usersGET(requete("GET", "/api/users", { token: tokJ1 }))).status).toBe(403);
    expect((await usersGET(requete("GET", "/api/users"))).status).toBe(401);
    expect((await usersGET(requete("GET", "/api/users", { token: tokLec }))).status).toBe(403);
  });
});

describe("API bannissement — commentaires et comptes", () => {
  let cast: Cast;
  let tokMod: string;
  let tokJ1: string;
  let tokDG: string;
  let commentaireId: string;

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokMod = await jeton(cast.mod.id);
    tokJ1 = await jeton(cast.j1.id);
    tokDG = await jeton(cast.dg.id);

    const slug = slugUnique("art");
    await superQ(
      DB,
      `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut, publie_le)
       SELECT $1, 'Article bannissement', 'Chapo de test suffisamment long.', '{"type":"doc","content":[]}'::jsonb,
              r.id, $2, 'publie', now()
         FROM rubriques r WHERE r.slug = 'politique'`,
      [slug, cast.j1.id],
    );
    const art = await superQ<{ id: string }>(DB, `SELECT id FROM articles WHERE slug = $1`, [slug]);
    const cm = await superQ<{ id: string }>(
      DB,
      `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
       VALUES ($1, $2, 'Commentaire à bannir', 'approuve') RETURNING id`,
      [art[0].id, cast.lecteur.id],
    );
    commentaireId = cm[0].id;
    await superQ(DB, `UPDATE profiles SET banni = false WHERE id = $1`, [cast.lecteur.id]);
  });

  it("bannir : modérateur →201/200 + profil banni ; motif court →400 ; journaliste OK aussi (matrice)", async () => {
    const ok = await bannirPOST(
      requete("POST", `/api/comments/${commentaireId}/bannir`, {
        token: tokMod,
        corps: { motif: "Propos injurieux répétés" },
      }),
      { params: Promise.resolve({ id: commentaireId }) },
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).banni).toBe(true);

    const profil = await superQ<{ banni: boolean }>(
      DB,
      `SELECT banni FROM profiles WHERE id = $1`,
      [cast.lecteur.id],
    );
    expect(profil[0].banni).toBe(true);

    const sansMotif = await bannirPOST(
      requete("POST", `/api/comments/${commentaireId}/bannir`, { token: tokMod, corps: { motif: "x" } }),
      { params: Promise.resolve({ id: commentaireId }) },
    );
    expect(sansMotif.status).toBe(400);

    // levée par le DG
    const leve = await userPATCH(
      requete("PATCH", `/api/users/${cast.lecteur.id}`, {
        token: tokDG,
        corps: { action: "debannir", motif: "Erreur de modération" },
      }),
      { params: Promise.resolve({ id: cast.lecteur.id }) },
    );
    expect(leve.status).toBe(200);
    const apres = await superQ<{ banni: boolean }>(
      DB,
      `SELECT banni FROM profiles WHERE id = $1`,
      [cast.lecteur.id],
    );
    expect(apres[0].banni).toBe(false);
  });

  it("bannir : journaliste →200 (droit de modération) ; anonyme →401 ; commentaire inexistant →400/404", async () => {
    const j1 = await bannirPOST(
      requete("POST", `/api/comments/${commentaireId}/bannir`, {
        token: tokJ1,
        corps: { motif: "Deuxième avertissement" },
      }),
      { params: Promise.resolve({ id: commentaireId }) },
    );
    expect(j1.status).toBe(200);

    const anon = await bannirPOST(
      requete("POST", `/api/comments/${commentaireId}/bannir`, {
        corps: { motif: "tentative anonyme" },
      }),
      { params: Promise.resolve({ id: commentaireId }) },
    );
    expect(anon.status).toBe(401);

    const inexistant = await bannirPOST(
      requete("POST", `/api/comments/00000000-0000-4000-8000-000000000000/bannir`, {
        token: tokMod,
        corps: { motif: "introuvable" },
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000000" }) },
    );
    expect([400, 404]).toContain(inexistant.status);

    // remettre propre pour les autres suites
    await superQ(DB, `UPDATE profiles SET banni = false WHERE id = $1`, [cast.lecteur.id]);
  });
});

describe("API commentaires — liste de modération (statut=)", () => {
  let cast: Cast;
  let tokMod: string;
  let tokLec: string;
  let slug: string;

  afterAll(async () => {
    // remise à zéro : les suites RLS comptent EXACTEMENT 35 rubriques actives
    await superQ(
      DB,
      `DELETE FROM commentaires WHERE article_id IN (SELECT id FROM articles WHERE slug = $1)`,
      [slug],
    );
    await superQ(DB, `DELETE FROM articles WHERE slug = $1`, [slug]);
    await superQ(DB, `DELETE FROM rubriques WHERE nom = 'Rubrique pré-modérée'`);
  });

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokMod = await jeton(cast.mod.id);
    tokLec = await jeton(cast.lecteur.id);
    slug = slugUnique("art");
    // Rubrique EN pré-modération : le trigger force alors statut='en_attente'
    const rub = await superQ<{ id: string }>(
      DB,
      `INSERT INTO rubriques (slug, nom, pre_moderation, ordre)
       VALUES ($1, 'Rubrique pré-modérée', true, 99) RETURNING id`,
      [slugUnique("rub")],
    );
    await superQ(
      DB,
      `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut)
       VALUES ($1, 'Article modération', 'Chapo de test suffisamment long.', '{"type":"doc","content":[]}'::jsonb,
               $2, $3, 'brouillon')`,
      [slug, rub[0].id, cast.j1.id],
    );
    const art = await superQ<{ id: string }>(DB, `SELECT id FROM articles WHERE slug = $1`, [slug]);
    await superQ(
      DB,
      `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
       VALUES ($1, $2, 'En attente de modération', 'en_attente')`,
      [art[0].id, cast.lecteur.id],
    );
  });

  it("modérateur →200 (liste globale) ; anonyme →401 ; lecteur →403 ; statut invalide →400", async () => {
    const ok = await commentsGET(
      requete("GET", "/api/comments?statut=en_attente&limite=50", { token: tokMod }),
    );
    expect(ok.status).toBe(200);
    const corps = await ok.json();
    expect(Array.isArray(corps.commentaires)).toBe(true);
    expect(corps.total).toBeGreaterThanOrEqual(1);
    expect(corps.commentaires[0]).toHaveProperty("article_slug");

    expect(
      (await commentsGET(requete("GET", "/api/comments?statut=en_attente"))).status,
    ).toBe(401);
    expect(
      (await commentsGET(requete("GET", "/api/comments?statut=en_attente", { token: tokLec }))).status,
    ).toBe(403);
    expect(
      (await commentsGET(requete("GET", "/api/comments?statut=nimporte", { token: tokMod }))).status,
    ).toBe(400);
  });

  it("lecture publique : sans statut → approuvés d'un article publié (comportement inchangé)", async () => {
    // Un article du seed (publie) : la lecture anon exclut les brouillons.
    const publie = await superQ<{ slug: string }>(
      DB,
      `SELECT slug FROM articles WHERE statut = 'publie' ORDER BY slug LIMIT 1`,
    );
    const ins = await superQ<{ id: string }>(
      DB,
      `INSERT INTO commentaires (article_id, auteur_id, contenu, statut)
       SELECT id, $2, 'Commentaire approuvé public', 'approuve'
         FROM articles WHERE slug = $1 RETURNING id`,
      [publie[0].slug, cast.lecteur.id],
    );
    // 0027 : la base impose « en_attente » à l'insertion → publication explicite
    await superQ(DB, `UPDATE commentaires SET statut = 'approuve' WHERE id = $1`, [ins[0].id]);
    try {
      const r = await commentsGET(requete("GET", `/api/comments?article=${publie[0].slug}`));
      expect(r.status).toBe(200);
      const corps = await r.json();
      expect(Array.isArray(corps.commentaires)).toBe(true);
      expect(corps.commentaires.every((c: { statut: string }) => c.statut === "approuve")).toBe(true);
      expect(corps.commentaires.map((c: { id: string }) => c.id)).toContain(ins[0].id);
    } finally {
      await superQ(DB, `DELETE FROM commentaires WHERE id = $1`, [ins[0].id]);
    }
  });
});

describe("API contact — formulaire réel", () => {
  beforeAll(async () => {
    await superQ(DB, `DELETE FROM rate_limits WHERE route = 'contact'`);
    await superQ(DB, `DELETE FROM messages_contact`);
  });

  it("dépôt valide →201 et enregistré en base", async () => {
    const r = await contactPOST(
      requete("POST", "/api/contact", {
        corps: {
          nom: "Visiteur Test",
          email: "visiteur@test.local",
          sujet: "Question rédaction",
          message: "Bonjour, ceci est un message de test suffisamment long.",
        },
      }),
    );
    expect(r.status).toBe(201);
    const lignes = await superQ(DB, `SELECT 1 FROM messages_contact WHERE email = 'visiteur@test.local'`);
    expect(lignes).toHaveLength(1);
  });

  it("honeypot rempli →201 simulé SANS écriture", async () => {
    const r = await contactPOST(
      requete("POST", "/api/contact", {
        corps: {
          nom: "Robot",
          email: "robot@test.local",
          sujet: "Spam",
          message: "Message de robot suffisamment long.",
          site: "http://spam.example",
        },
      }),
    );
    expect(r.status).toBe(201);
    const lignes = await superQ(DB, `SELECT 1 FROM messages_contact WHERE email = 'robot@test.local'`);
    expect(lignes).toHaveLength(0);
  });

  it("champs invalides →400 ; quota3/h →429 à la4e", async () => {
    // purge du compteur : les tests précédents ont consommé du quota
    await superQ(DB, `DELETE FROM rate_limits WHERE route = 'contact'`);
    const invalide = await contactPOST(
      requete("POST", "/api/contact", {
        corps: { nom: "X", email: "pas-un-email", sujet: "ok", message: "court" },
      }),
    );
    expect(invalide.status).toBe(400);

    for (let i = 0; i < 3; i++) {
      const r = await contactPOST(
        requete("POST", "/api/contact", {
          corps: {
            nom: `Quota ${i}`,
            email: `quota${i}@test.local`,
            sujet: `Sujet ${i}`,
            message: "Message de quota suffisamment long.",
          },
        }),
      );
      expect(r.status).toBe(201);
    }
    const trop = await contactPOST(
      requete("POST", "/api/contact", {
        corps: {
          nom: "Quota 4",
          email: "quota4@test.local",
          sujet: "Sujet 4",
          message: "Message de quota suffisamment long.",
        },
      }),
    );
    expect(trop.status).toBe(429);
  });
});

describe("API push admin — envoi réel en file", () => {
  let cast: Cast;
  let tokDG: string;
  let tokJ1: string;

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokDG = await jeton(cast.dg.id);
    tokJ1 = await jeton(cast.j1.id);
    await superQ(DB, `DELETE FROM rate_limits WHERE route = 'push_envoi'`);
  });

  afterAll(async () => {
    // isole les assertions globales des suites RLS (« clics > 0 »)
    await superQ(DB, `DELETE FROM push_envois WHERE titre = 'Test envoi manuel'`);
  });

  it("GET envois : direction →200 (sans secrets d'abonnés) ; journaliste →403", async () => {
    const ok = await envoisGET(requete("GET", "/api/push/envois", { token: tokDG }));
    expect(ok.status).toBe(200);
    const corps = await ok.json();
    expect(Array.isArray(corps.envois)).toBe(true);
    expect(typeof corps.abonnes).toBe("number");
    expect(Array.isArray(corps.abonnesDetail)).toBe(true);
    if (corps.abonnesDetail.length > 0) {
      expect(corps.abonnesDetail[0]).not.toHaveProperty("endpoint");
      expect(corps.abonnesDetail[0]).not.toHaveProperty("p256dh");
    }

    expect((await envoisGET(requete("GET", "/api/push/envois", { token: tokJ1 }))).status).toBe(403);
  });

  it("POST envoyer : direction →201 + envoi en base ; journaliste →403 ; message trop long →400", async () => {
    const avant = await superQ<{ n: string }>(DB, `SELECT count(*)::text AS n FROM push_envois`);
    const r = await envoyerPOST(
      requete("POST", "/api/push/envoyer", {
        token: tokDG,
        corps: { titre: "Test envoi manuel", message: "Contenu de test pour la file push.", urgent: false },
      }),
    );
    expect(r.status).toBe(201);
    const corps = await r.json();
    expect(corps.envoi.id).toBeTruthy();
    expect(corps.file).toHaveProperty("traites");

    const apres = await superQ<{ n: string }>(DB, `SELECT count(*)::text AS n FROM push_envois`);
    expect(Number(apres[0].n)).toBe(Number(avant[0].n) + 1);

    const ligne = await superQ<{ titre: string; statut: string }>(
      DB,
      `SELECT titre, statut FROM push_envois WHERE id = $1`,
      [corps.envoi.id],
    );
    expect(ligne[0].titre).toBe("Test envoi manuel");
    expect(["envoye", "en_attente", "echec"]).toContain(ligne[0].statut);

    const j1 = await envoyerPOST(
      requete("POST", "/api/push/envoyer", {
        token: tokJ1,
        corps: { titre: "Interdit", message: "Un journaliste ne peut pas pousser." },
      }),
    );
    expect(j1.status).toBe(403);

    const tropLong = await envoyerPOST(
      requete("POST", "/api/push/envoyer", {
        token: tokDG,
        corps: { titre: "Test", message: "x".repeat(141) },
      }),
    );
    expect(tropLong.status).toBe(400);
  });
});
