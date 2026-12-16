// =====================================================================
// INTÉGRATION API — module5 « Commentaires » :
//   · GET : seuls les approuvés sont rendus au public
//   · POST : visiteur (nom + jeton de formulaire) ou lecteur connecté,
//     modération systématique (0027), anti-spam (origine, robots, piège,
//     jeton signé, quotas par IP / visiteur / compte)
//   · signaler : lecteur connecté, quota,3 → file de modération
//   · PATCH : modération réservée aux modérateurs (motif si refus)
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { GET as listeGET, POST as creationPOST } from "../../src/app/api/comments/route";
import { POST as signalerPOST } from "../../src/app/api/comments/[id]/signaler/route";
import { PATCH as modererPATCH } from "../../src/app/api/comments/[id]/route";
import { creerUtilisateur, superQ } from "../helpers/db";
import { jetonCommentaire } from "../../src/lib/server/commentaires";
import { creerCast, type Cast, ipDeTest } from "../helpers/fixtures";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";
// Secret des jetons de formulaire et des empreintes (≥ 32 caractères)
process.env.VUES_SECRET = "secret-de-test-commentaires-0123456789abcdef";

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
  // En-têtes d'un vrai navigateur sur le site : depuis 0027 un dépôt venu
  // d'un autre site ou d'un robot est refusé avant tout traitement.
  const headers = new Headers({
    "content-type": "application/json",
    origin: "http://test.local",
    "sec-fetch-site": "same-origin",
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36",
  });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  if (opts.ip) headers.set("x-forwarded-for", ipDeTest(opts.ip));
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

/** Insère un commentaire puis lui donne le statut voulu (la base impose « en_attente » à l'insertion). */
async function insererCommentaire(slug: string, auteur: string, contenu: string, statut: string): Promise<string> {
  const id = (
    await superQ<{ id: string }>(
      DB,
      `INSERT INTO commentaires (article_id, auteur_id, contenu)
       VALUES ((SELECT id FROM articles WHERE slug = $1), $2, $3) RETURNING id`,
      [slug, auteur, contenu],
    )
  )[0].id;
  if (statut !== "en_attente") await superQ(DB, `UPDATE commentaires SET statut = $2 WHERE id = $1`, [id, statut]);
  return id;
}

/** Jeton de formulaire « affiché il y a 5 s » (délai minimal respecté). */
function formulaire(slug: string): { jeton: string; t: number } {
  return jetonCommentaire(slug, Date.now() - 5000)!;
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
    const approuve = await insererCommentaire(articleLibre, cast.lecteur.id, "Commentaire approuvé public.", "approuve");
    const attente = await insererCommentaire(articleLibre, cast.lecteur.id, "Commentaire en attente secret.", "en_attente");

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

  it("POST visiteur : nom obligatoire, jeton de formulaire exigé ; contenu trop court →400", async () => {
    // sans nom → 400
    const sansNom = await creationPOST(
      requete("POST", "/api/comments", { corps: { article: articleLibre, contenu: "Bonjour tout le monde.", ...formulaire(articleLibre) }, ip: "ip-vis-0" }),
    );
    expect(sansNom.status).toBe(400);
    // sans jeton de formulaire → 403 (robot qui poste sans afficher la page)
    const sansJeton = await creationPOST(
      requete("POST", "/api/comments", { corps: { article: articleLibre, nom: "Jean Visiteur", contenu: "Bonjour tout le monde." }, ip: "ip-vis-1" }),
    );
    expect(sansJeton.status).toBe(403);
    // jeton tout juste délivré (moins de 3 s) → 400
    const tropTot = jetonCommentaire(articleLibre, Date.now())!;
    const rapide = await creationPOST(
      requete("POST", "/api/comments", { corps: { article: articleLibre, nom: "Jean Visiteur", contenu: "Bonjour tout le monde.", ...tropTot }, ip: "ip-vis-2" }),
    );
    expect(rapide.status).toBe(400);

    const court = await creationPOST(
      requete("POST", "/api/comments", {
        token: tokLecteur,
        corps: { article: articleLibre, contenu: "x" },
        ip: "ip-cmt-court",
      }),
    );
    expect(court.status).toBe(400);
  });

  it("POST visiteur valide → 201, en attente, signé de son pseudonyme", async () => {
    const rep = await creationPOST(
      requete("POST", "/api/comments", {
        corps: { article: articleLibre, nom: "Jean Visiteur", contenu: "Merci pour cet article très clair.", site: "", ...formulaire(articleLibre) },
        ip: "ip-vis-ok",
      }),
    );
    expect(rep.status).toBe(201);
    const { commentaire } = await rep.json();
    expect(commentaire.statut).toBe("en_attente");
    const ligne = await superQ<{ auteur_id: string | null; auteur_nom: string; empreinte_ip: string }>(
      DB,
      `SELECT auteur_id, auteur_nom, empreinte_ip FROM commentaires WHERE id = $1`,
      [commentaire.id],
    );
    expect(ligne[0].auteur_id).toBeNull();
    expect(ligne[0].auteur_nom).toBe("Jean Visiteur");
    // jamais l'adresse IP en clair : empreinte HMAC
    expect(ligne[0].empreinte_ip).toMatch(/^[0-9a-f]{64}$/);
  });

  it("champ piège rempli : faux succès, rien d'enregistré", async () => {
    const contenu = `Publicité automatique ${Date.now()}.`;
    const rep = await creationPOST(
      requete("POST", "/api/comments", {
        corps: { article: articleLibre, nom: "Robot", contenu, site: "http://spam.example", ...formulaire(articleLibre) },
        ip: "ip-vis-piege",
      }),
    );
    expect(rep.status).toBe(201);
    expect(await superQ(DB, `SELECT 1 FROM commentaires WHERE contenu = $1`, [contenu])).toHaveLength(0);
  });

  it("rubrique SANS pré-modération : le compte connecté attend aussi la modération (0027)", async () => {
    const rep = await creationPOST(
      requete("POST", "/api/comments", {
        token: tokLecteur,
        corps: { article: articleLibre, contenu: "Article très intéressant, merci à la rédaction." },
        ip: "ip-cmt-libre-1",
      }),
    );
    expect(rep.status).toBe(201);
    const { commentaire } = await rep.json();
    expect(commentaire.statut).toBe("en_attente");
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

  it("anti-spam : 6 dépôts /10 min par IP, puis 429", async () => {
    // compte neuf pour ne compter que les dépôts de ce scénario
    const presse = await creerUtilisateur(DB, { email: `presse-ip-${Date.now()}@test.local`, nom: "Lecteur pressé" });
    const tok = await jeton(presse.id);
    const ip = `ip-cmt-freq-${Date.now()}`;
    for (let i = 1; i <= 6; i++) {
      const r = await creationPOST(
        requete("POST", "/api/comments", { token: tok, corps: { article: articleLibre, contenu: `Message de fréquence numéro ${i} pour le test.` }, ip }),
      );
      expect(r.status).toBe(201);
    }
    const septieme = await creationPOST(
      requete("POST", "/api/comments", { token: tok, corps: { article: articleLibre, contenu: "Septième message trop rapide." }, ip }),
    );
    expect(septieme.status).toBe(429);
  });

  it("anti-spam : 10 commentaires /10 min par compte (même en changeant d'IP), puis 429", async () => {
    const presse = await creerUtilisateur(DB, { email: `presse-compte-${Date.now()}@test.local`, nom: "Lecteur infatigable" });
    const tok = await jeton(presse.id);
    for (let i = 1; i <= 10; i++) {
      const r = await creationPOST(
        requete("POST", "/api/comments", { token: tok, corps: { article: articleLibre, contenu: `Avis numéro ${i} de ce lecteur.` }, ip: `ip-cmt-compte-${Date.now()}-${i}` }),
      );
      expect(r.status).toBe(201);
    }
    const onzieme = await creationPOST(
      requete("POST", "/api/comments", { token: tok, corps: { article: articleLibre, contenu: "Onzième avis trop rapide." }, ip: `ip-cmt-compte-${Date.now()}-11` }),
    );
    expect(onzieme.status).toBe(429);
  });

  it("signalement : connexion requise,3 signalements → signalé, quota IP", async () => {
    // création d'un commentaire approuvé à signaler
    const cible = await insererCommentaire(articleLibre, cast.j1.id, "Commentaire à signaler publiquement.", "approuve");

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
      cibles.push(await insererCommentaire(articleLibre, cast.j1.id, `Commentaire quota numéro ${i} pour le test.`, "approuve"));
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
