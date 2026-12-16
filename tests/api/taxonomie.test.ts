// =====================================================================
// INTÉGRATION API — gestion de la taxonomie :
//   · rubriques : CRUD (direction = DG+REC ; suppression = DG seul,
//     refusée si des articles sont rattachés)
//   · sous-rubriques : CRUD (mêmes droits)
//   · mots-clés : création = rédaction (DG+REC+journaliste),
//     modification = direction, suppression = DG
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { GET as rubriquesGET, POST as rubriquesPOST } from "../../src/app/api/rubriques/route";
import {
  DELETE as rubriqueDELETE,
  PATCH as rubriquePATCH,
} from "../../src/app/api/rubriques/[slug]/route";
import { GET as sousGET, POST as sousPOST } from "../../src/app/api/sous-rubriques/route";
import {
  DELETE as sousDELETE,
  PATCH as sousPATCH,
} from "../../src/app/api/sous-rubriques/[id]/route";
import { GET as motsGET, POST as motsPOST } from "../../src/app/api/mots-cles/route";
import {
  DELETE as motDELETE,
  PATCH as motPATCH,
} from "../../src/app/api/mots-cles/[id]/route";
import { superQ } from "../helpers/db";
import { articleDe, creerCast, slugUnique, type Cast } from "../helpers/fixtures";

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

function requete(methode: string, url: string, opts: { token?: string; corps?: unknown } = {}): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

describe("API taxonomie — rubriques", () => {
  let cast: Cast;
  let tokDG: string;
  let tokREC: string;
  let tokJ1: string;
  const slug = slugUnique("rub");

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokDG = await jeton(cast.dg.id);
    tokREC = await jeton(cast.rec.id);
    tokJ1 = await jeton(cast.j1.id);
  });

  it("création : direction201 ; journaliste403 ; slug invalide400 ; doublon409", async () => {
    const ok = await rubriquesPOST(
      requete("POST", "/api/rubriques", {
        token: tokREC,
        corps: { slug, nom: "Rubrique de test", ordre: 99, couleur: "#123456" },
      }),
    );
    expect(ok.status).toBe(201);
    expect((await ok.json()).rubrique.slug).toBe(slug);

    expect(
      (
        await rubriquesPOST(
          requete("POST", "/api/rubriques", {
            token: tokJ1,
            corps: { slug: slugUnique("rub"), nom: "Interdit", ordre: 98 },
          }),
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await rubriquesPOST(
          requete("POST", "/api/rubriques", {
            token: tokDG,
            corps: { slug: "Slug Invalide!", nom: "X", ordre: 97 },
          }),
        )
      ).status,
    ).toBe(400);

    const doublon = await rubriquesPOST(
      requete("POST", "/api/rubriques", {
        token: tokDG,
        corps: { slug, nom: "Encore", ordre: 96 },
      }),
    );
    expect(doublon.status).toBe(409);

    // visible publiquement (GET public)
    const liste = await (await rubriquesGET()).json();
    expect(liste.rubriques.some((r: { slug: string }) => r.slug === slug)).toBe(true);
  });

  it("modification : direction ; journaliste403 ; champs Zod400", async () => {
    expect(
      (
        await rubriquePATCH(
          requete("PATCH", `/api/rubriques/${slug}`, { token: tokJ1, corps: { nom: "Hack" } }),
          { params: Promise.resolve({ slug }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await rubriquePATCH(
          requete("PATCH", `/api/rubriques/${slug}`, { token: tokDG, corps: {} }),
          { params: Promise.resolve({ slug }) },
        )
      ).status,
    ).toBe(400);

    const ok = await rubriquePATCH(
      requete("PATCH", `/api/rubriques/${slug}`, {
        token: tokDG,
        corps: { nom: "Rubrique test modifiée", pre_moderation: true },
      }),
      { params: Promise.resolve({ slug }) },
    );
    expect(ok.status).toBe(200);

    const row = await superQ<{ nom: string; pre_moderation: boolean }>(
      DB,
      `SELECT nom, pre_moderation FROM rubriques WHERE slug = $1`,
      [slug],
    );
    expect(row[0].nom).toBe("Rubrique test modifiée");
    expect(row[0].pre_moderation).toBe(true);
  });

  it("suppression : refusée si articles rattachés ; DG seul ; sinon200", async () => {
    // rattachons un article
    await articleDe(DB, cast.j1, { statut: "brouillon", rubrique: slug });

    const liees = await rubriqueDELETE(
      requete("DELETE", `/api/rubriques/${slug}`, { token: tokDG }),
      { params: Promise.resolve({ slug }) },
    );
    expect(liees.status).toBe(409);

    // REC ne supprime pas (DG seul)
    const rec = await rubriqueDELETE(
      requete("DELETE", `/api/rubriques/${slug}`, { token: tokREC }),
      { params: Promise.resolve({ slug }) },
    );
    expect(rec.status).toBe(403);

    // sans article : DG peut supprimer
    await superQ(
      DB,
      `DELETE FROM articles WHERE rubrique_id = (SELECT id FROM rubriques WHERE slug = $1)`,
      [slug],
    );
    const ok = await rubriqueDELETE(
      requete("DELETE", `/api/rubriques/${slug}`, { token: tokDG }),
      { params: Promise.resolve({ slug }) },
    );
    expect(ok.status).toBe(200);
    expect(await superQ(DB, `SELECT 1 x FROM rubriques WHERE slug = $1`, [slug])).toHaveLength(0);
  });
});

describe("API taxonomie — sous-rubriques", () => {
  let cast: Cast;
  let tokDG: string;
  let tokJ1: string;
  const rubrique = "politique";
  const slug = slugUnique("sous");

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokDG = await jeton(cast.dg.id);
    tokJ1 = await jeton(cast.j1.id);
  });

  it("création + lecture publique + modification + suppression", async () => {
    const createur = await sousPOST(
      requete("POST", "/api/sous-rubriques", {
        token: tokDG,
        corps: { rubrique, slug, nom: "Sous-rubrique test", ordre: 5 },
      }),
    );
    expect(createur.status).toBe(201);
    const id = (await createur.json()).sousRubrique.id as string;

    // journaliste : refusé
    expect(
      (
        await sousPOST(
          requete("POST", "/api/sous-rubriques", {
            token: tokJ1,
            corps: { rubrique, slug: slugUnique("sous"), nom: "Non" },
          }),
        )
      ).status,
    ).toBe(403);

    // rubrique parente inconnue →404
    expect(
      (
        await sousPOST(
          requete("POST", "/api/sous-rubriques", {
            token: tokDG,
            corps: { rubrique: "rubrique-inexistante", slug: slugUnique("sous"), nom: "Xx" },
          }),
        )
      ).status,
    ).toBe(404);

    // GET public
    const liste = await (await sousGET()).json();
    expect(liste.sousRubriques.some((s: { slug: string }) => s.slug === slug)).toBe(true);

    const maj = await sousPATCH(
      requete("PATCH", `/api/sous-rubriques/${id}`, { token: tokDG, corps: { nom: "Renommée" } }),
      { params: Promise.resolve({ id }) },
    );
    expect(maj.status).toBe(200);

    const sup = await sousDELETE(
      requete("DELETE", `/api/sous-rubriques/${id}`, { token: tokDG }),
      { params: Promise.resolve({ id }) },
    );
    expect(sup.status).toBe(200);
    expect(await superQ(DB, `SELECT 1 x FROM sous_rubriques WHERE id = $1`, [id])).toHaveLength(0);
  });
});

describe("API taxonomie — mots-clés", () => {
  let cast: Cast;
  let tokDG: string;
  let tokJ1: string;
  let idCible: string;
  const libelle = `mots-cles-test-${Date.now()}`;

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokDG = await jeton(cast.dg.id);
    tokJ1 = await jeton(cast.j1.id);
  });

  it("création par un journaliste (rédaction) ; libelle normalisé ; doublon409", async () => {
    const ok = await motsPOST(
      requete("POST", "/api/mots-cles", { token: tokJ1, corps: { libelle: ` ${libelle} ` } }),
    );
    expect(ok.status).toBe(201);
    const row = await ok.json();
    expect(row.motCle.libelle).toBe(libelle); // minuscules
    idCible = row.motCle.id as string;

    const doublon = await motsPOST(
      requete("POST", "/api/mots-cles", { token: tokDG, corps: { libelle } }),
    );
    expect(doublon.status).toBe(409);

    // lecture publique
    const liste = await (await motsGET()).json();
    expect(liste.motsCles.some((m: { libelle: string }) => m.libelle === libelle)).toBe(true);
  });

  it("modification : direction ; journaliste403 ; suppression : DG seul", async () => {
    expect(
      (
        await motPATCH(
          requete("PATCH", `/api/mots-cles/${idCible}`, { token: tokJ1, corps: { libelle: "autre" } }),
          { params: Promise.resolve({ id: idCible }) },
        )
      ).status,
    ).toBe(403);

    const maj = await motPATCH(
      requete("PATCH", `/api/mots-cles/${idCible}`, {
        token: tokDG,
        corps: { libelle: `${libelle}-maj` },
      }),
      { params: Promise.resolve({ id: idCible }) },
    );
    expect(maj.status).toBe(200);

    // rattachons le mot-clé à un article → suppression refusée
    const idArt = await articleDe(DB, cast.j1, { statut: "brouillon" });
    await superQ(
      DB,
      `INSERT INTO articles_mots_cles (article_id, mot_cle_id) VALUES ($1, $2)`,
      [idArt, idCible],
    );
    const lie = await motDELETE(
      requete("DELETE", `/api/mots-cles/${idCible}`, { token: tokDG }),
      { params: Promise.resolve({ id: idCible }) },
    );
    expect(lie.status).toBe(409);

    await superQ(DB, `DELETE FROM articles_mots_cles WHERE mot_cle_id = $1`, [idCible]);
    const sup = await motDELETE(
      requete("DELETE", `/api/mots-cles/${idCible}`, { token: tokDG }),
      { params: Promise.resolve({ id: idCible }) },
    );
    expect(sup.status).toBe(200);
    expect(await superQ(DB, `SELECT 1 x FROM mots_cles WHERE id = $1`, [idCible])).toHaveLength(0);
  });
});
