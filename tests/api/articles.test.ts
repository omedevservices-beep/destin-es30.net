// =====================================================================
// INTÉGRATION API — module3 « Articles » :
//   · GET liste : le public ne voit que les publiés (RLS)
//   · POST : rédaction uniquement, naît en brouillon
//   · PATCH autosave : ses brouillons seulement, publié =409
//   · workflow via API : brouillon → relecture → publication → push
//   · vues : compteur + quota10/10 min par IP
//   · recherche FTS : publiés uniquement
//   · rubriques : les14 du cahier
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { GET as listeGET, POST as listePOST } from "../../src/app/api/articles/route";
import { GET as detailGET, PATCH as detailPATCH } from "../../src/app/api/articles/[slug]/route";
import { POST as vuePOST } from "../../src/app/api/articles/[slug]/vue/route";
import { POST as workflowPOST } from "../../src/app/api/articles/[slug]/workflow/route";
import { GET as rechercheGET } from "../../src/app/api/recherche/route";
import { GET as rubriquesGET } from "../../src/app/api/rubriques/route";
import { superQ } from "../helpers/db";
import { articleDe, creerCast, type Cast } from "../helpers/fixtures";

// Env AVANT la première requête (le pool est créé à la première usage)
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

function requete(
  methode: string,
  url: string,
  opts: { token?: string; corps?: unknown; ip?: string } = {},
): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  if (opts.ip) headers.set("x-forwarded-for", opts.ip);
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

describe("API /api/articles", () => {
  let cast: Cast;
  let tokJ1: string;
  let tokJ2: string;
  let tokRec: string;
  let publie: { slug: string; titre: string };
  let brouillon: { slug: string; titre: string };

  const corpsValide = (titre: string) => ({
    titre,
    chapo: "Chapô de test suffisamment long pour satisfaire les contraintes de validation.",
    contenu: { blocs: ["paragraphe de test"] },
    rubrique: "politique",
    type: "fait",
    urgent: false,
  });

  beforeAll(async () => {
    cast = await creerCast(DB);
    [tokJ1, tokJ2, tokRec] = await Promise.all([
      jeton(cast.j1.id),
      jeton(cast.j2.id),
      jeton(cast.rec.id),
    ]);

    // article publié de référence (fixture superuser)
    await articleDe(DB, cast.j1, {
      statut: "publie",
      publieLe: new Date(Date.now() - 1000),
      titre: "Article publié API",
    });
    const rows = await superQ<{ slug: string; titre: string }>(
      DB,
      `SELECT slug, titre FROM articles WHERE titre = 'Article publié API' ORDER BY cree_le DESC LIMIT 1`,
    );
    publie = { slug: rows[0].slug, titre: rows[0].titre };
  });

  it("GET liste : le public ne voit que les publiés", async () => {
    // création d'un brouillon via l'API
    const rep = await listePOST(requete("POST", "/api/articles", { token: tokJ1, corps: corpsValide("Brouillon API secret") }));
    expect(rep.status).toBe(201);
    brouillon = (await rep.json()).article;

    const liste = await listeGET(requete("GET", "/api/articles?limite=50"));
    expect(liste.status).toBe(200);
    const data = await liste.json();
    const titres: string[] = data.articles.map((a: { titre: string }) => a.titre);
    expect(titres).toContain(publie.titre);
    expect(titres).not.toContain("Brouillon API secret");
    // aucun statut non publié ne doit apparaître pour un visiteur
    expect(data.articles.every((a: { statut: string }) => a.statut === "publie")).toBe(true);
  });

  it("POST anonyme →401 ; corps invalide →400", async () => {
    const anonyme = await listePOST(requete("POST", "/api/articles", { corps: corpsValide("X") }));
    expect(anonyme.status).toBe(401);

    const invalide = await listePOST(
     requete("POST", "/api/articles", { token: tokJ1, corps: { titre: "X", rubrique: "politique" } }),
    );
    expect(invalide.status).toBe(400);
    const detail = await invalide.json();
    expect(Array.isArray(detail.champs)).toBe(true);
  });

  it("détail : brouillon invisible du public, visible de son auteur", async () => {
    const anon = await detailGET(requete("GET", `/api/articles/${brouillon.slug}`), {
      params: Promise.resolve({ slug: brouillon.slug }),
    });
    expect(anon.status).toBe(404);

    const auteur = await detailGET(requete("GET", `/api/articles/${brouillon.slug}`, { token: tokJ1 }), {
      params: Promise.resolve({ slug: brouillon.slug }),
    });
    expect(auteur.status).toBe(200);
    expect((await auteur.json()).article.statut).toBe("brouillon");

    // un collègue ne le voit pas
    const collegue = await detailGET(requete("GET", `/api/articles/${brouillon.slug}`, { token: tokJ2 }), {
      params: Promise.resolve({ slug: brouillon.slug }),
    });
    expect(collegue.status).toBe(404);
  });

  it("PATCH autosave : l'auteur met à jour son brouillon, pas celui des autres", async () => {
    const maj = await detailPATCH(
      requete("PATCH", `/api/articles/${brouillon.slug}`, {
        token: tokJ1,
        corps: { chapo: "Chapô autosauvegardé et suffisamment long pour la validation." },
      }),
      { params: Promise.resolve({ slug: brouillon.slug }) },
    );
    expect(maj.status).toBe(200);
    expect((await maj.json()).article.statut).toBe("brouillon");

    const parAutre = await detailPATCH(
      requete("PATCH", `/api/articles/${brouillon.slug}`, {
        token: tokJ2,
        corps: { chapo: "Tentative de modification par un collègue suffisamment longue." },
      }),
      { params: Promise.resolve({ slug: brouillon.slug }) },
    );
    expect(parAutre.status).toBe(404);

    // publié : refusé (trigger TABLE_IMMUABLE →409)
    const surPublie = await detailPATCH(
      requete("PATCH", `/api/articles/${publie.slug}`, {
        token: tokJ1,
        corps: { chapo: "Tentative de modification directe d un publié suffisamment longue." },
      }),
      { params: Promise.resolve({ slug: publie.slug }) },
    );
    expect(surPublie.status).toBe(409);
  });

  it("workflow via API : brouillon → relecture → publication → push en file", async () => {
    // soumission par l'auteur
    const s1 = await workflowPOST(requete("POST", `/api/articles/${brouillon.slug}/workflow`, { token: tokJ1, corps: { action: "soumettre" } }), {
      params: Promise.resolve({ slug: brouillon.slug }),
    });
    expect(s1.status).toBe(200);
    expect((await s1.json()).article.statut).toBe("en_relecture");

    // le journaliste ne publie pas
    const s2 = await workflowPOST(requete("POST", `/api/articles/${brouillon.slug}/workflow`, { token: tokJ1, corps: { action: "publier" } }), {
      params: Promise.resolve({ slug: brouillon.slug }),
    });
    expect(s2.status).toBe(403);

    // le rédacteur en chef publie
    const s3 = await workflowPOST(requete("POST", `/api/articles/${brouillon.slug}/workflow`, { token: tokRec, corps: { action: "publier" } }), {
      params: Promise.resolve({ slug: brouillon.slug }),
    });
    expect(s3.status).toBe(200);
    expect((await s3.json()).article.statut).toBe("publie");

    // le push est en file d'attente (preuve du parcours complet)
    const envois = await superQ<{ statut: string }>(
      DB,
      `SELECT e.statut FROM push_envois e JOIN articles a ON a.id = e.article_id WHERE a.slug = $1`,
      [brouillon.slug],
    );
    expect(envois).toHaveLength(1);
    expect(envois[0].statut).toBe("en_attente");
  });

  it("retrait : motif exigé (Zod400), sinon application (RPC)", async () => {
    const sansMotif = await workflowPOST(
      requete("POST", `/api/articles/${brouillon.slug}/workflow`, { token: tokRec, corps: { action: "retirer" } }),
      { params: Promise.resolve({ slug: brouillon.slug }) },
    );
    expect(sansMotif.status).toBe(400);

    const avecMotif = await workflowPOST(
      requete("POST", `/api/articles/${brouillon.slug}/workflow`, {
        token: tokRec,
        corps: { action: "retirer", motif: "Erreur factuelle avérée" },
      }),
      { params: Promise.resolve({ slug: brouillon.slug }) },
    );
    expect(avecMotif.status).toBe(200);
    expect((await avecMotif.json()).article.statut).toBe("retire");
  });

  it("vues : compteur public + quota10/10 min par IP", async () => {
    const ip = `ip-api-vues-${Date.now()}`;
    const r1 = await vuePOST(requete("POST", `/api/articles/${publie.slug}/vue`, { ip }), {
      params: Promise.resolve({ slug: publie.slug }),
    });
    expect(r1.status).toBe(200);
    expect((await r1.json()).vues).toBeGreaterThanOrEqual(1);

    //10 appels dans la fenêtre (le1er a déjà consommé1)
    for (let i = 0; i < 9; i++) {
      const ri = await vuePOST(requete("POST", `/api/articles/${publie.slug}/vue`, { ip }), {
        params: Promise.resolve({ slug: publie.slug }),
      });
      expect(ri.status).toBe(200);
    }
    //11e : quota dépassé
    const r11 = await vuePOST(requete("POST", `/api/articles/${publie.slug}/vue`, { ip }), {
      params: Promise.resolve({ slug: publie.slug }),
    });
    expect(r11.status).toBe(429);

    // article inexistant →400 (validation), pas une erreur500
    const rX = await vuePOST(requete("POST", `/api/articles/slug-inexistant-abc/vue`, { ip: `${ip}-x` }), {
      params: Promise.resolve({ slug: "slug-inexistant-abc" }),
    });
    expect(rX.status).toBe(400);
  });

  it("recherche FTS : publies uniquement, termes du titre", async () => {
    const r = await rechercheGET(requete("GET", "/api/recherche?q=publié%20API&limite=10"));
    expect(r.status).toBe(200);
    const data = await r.json();
    const titres: string[] = data.articles.map((a: { titre: string }) => a.titre);
    expect(titres).toContain(publie.titre);
    expect(titres).not.toContain("Brouillon API secret");

    // requête trop courte →400
    const court = await rechercheGET(requete("GET", "/api/recherche?q=a"));
    expect(court.status).toBe(400);
  });

  it("rubriques : les 35 du menu (migration 0021), source de vérité en base", async () => {
    const r = await rubriquesGET();
    expect(r.status).toBe(200);
    const data = await r.json();
    expect(data.rubriques).toHaveLength(35);
    expect(data.rubriques.map((x: { slug: string }) => x.slug)).toContain("international");
    expect(data.rubriques.every((x: { ordre: number }) => x.ordre > 0)).toBe(true);
  });
});
