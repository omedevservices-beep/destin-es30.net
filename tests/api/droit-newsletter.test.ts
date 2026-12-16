// =====================================================================
// INTÉGRATION API — module7 « Droit de réponse » (art.4) +
// « Newsletter » (double opt-in V1) :
//   · dépôt public Zod + honeypot + quota3/h → « recue »
//   · traitement DG/REC (en_cours → traitee/publiee/rejettee)
//   · journal : direction seulement
//   · newsletter : inscription → confirmation → désabonnement
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { POST as droitPOST, GET as droitGET } from "../../src/app/api/droit-de-reponse/route";
import { PATCH as droitPATCH } from "../../src/app/api/droit-de-reponse/[id]/route";
import { POST as newsletterPOST } from "../../src/app/api/newsletter/subscribe/route";
import { GET as confirmGET } from "../../src/app/api/newsletter/confirm/route";
import { GET as unsubscribeGET } from "../../src/app/api/newsletter/unsubscribe/route";
import { superQ } from "../helpers/db";
import { articleDe, creerCast, type Cast, ipDeTest } from "../helpers/fixtures";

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
  if (opts.ip) headers.set("x-forwarded-for", ipDeTest(opts.ip));
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

const corpsValide = (over: Record<string, unknown> = {}) => ({
  demandeur_nom: "Amina Ben Salah",
  contact: "amina@example.org",
  texte_demande:
    "Je demande la rectification de l'information diffusée concernant les faits rapportés dans cet article.",
  ...over,
});

describe("API droit de réponse", () => {
  let cast: Cast;
  let tokDG: string;
  let tokJ1: string;
  let slugPublie: string;

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokDG = await jeton(cast.dg.id);
    tokJ1 = await jeton(cast.j1.id);
    const idPublie = await articleDe(DB, cast.j1, { statut: "publie", rubrique: "politique" });
    const rows = await superQ<{ slug: string }>(DB, `SELECT slug FROM articles WHERE id = $1`, [idPublie]);
    slugPublie = rows[0].slug;
  });

  it("dépôt anonyme valide →201 ; honeypot → faux succès sans écriture", async () => {
    const r = await droitPOST(
      requete("POST", "/api/droit-de-reponse", { corps: corpsValide({ article_slug: slugPublie }), ip: "ip-dr-1" }),
    );
    expect(r.status).toBe(201);
    expect((await r.json()).statut).toBe("recue");

    const avant = await superQ<{ n: string }>(
      DB,
      `SELECT count(*)::text AS n FROM demandes_droit_reponse`,
    );
    const honeypot = await droitPOST(
      requete("POST", "/api/droit-de-reponse", { corps: corpsValide({ site: "http://robot.tld" }), ip: "ip-dr-hp" }),
    );
    expect(honeypot.status).toBe(201);
    const apres = await superQ<{ n: string }>(
      DB,
      `SELECT count(*)::text AS n FROM demandes_droit_reponse`,
    );
    expect(apres[0].n).toBe(avant[0].n);
  });

  it("validation : texte court →400 ; article introuvable →400 ; quota3/h →429", async () => {
    const court = await droitPOST(
      requete("POST", "/api/droit-de-reponse", { corps: corpsValide({ texte_demande: "trop court" }), ip: "ip-dr-v" }),
    );
    expect(court.status).toBe(400);

    const mauvaisSlug = await droitPOST(
      requete("POST", "/api/droit-de-reponse", { corps: corpsValide({ article_slug: "slug-inexistant-999" }), ip: "ip-dr-v2" }),
    );
    expect(mauvaisSlug.status).toBe(400);

    const ip = `ip-dr-q-${Date.now()}`;
    for (let i = 0; i < 3; i++) {
      const r = await droitPOST(
        requete("POST", "/api/droit-de-reponse", { corps: corpsValide(), ip }),
      );
      expect(r.status).toBe(201);
    }
    const quatrieme = await droitPOST(
      requete("POST", "/api/droit-de-reponse", { corps: corpsValide(), ip }),
    );
    expect(quatrieme.status).toBe(429);
  });

  it("consultation : anonyme401, journaliste403, direction200", async () => {
    expect((await droitGET(requete("GET", "/api/droit-de-reponse"))).status).toBe(401);
    expect(
      (await droitGET(requete("GET", "/api/droit-de-reponse", { token: tokJ1 }))).status,
    ).toBe(403);

    const r = await droitGET(requete("GET", "/api/droit-de-reponse", { token: tokDG }));
    expect(r.status).toBe(200);
    const corps = await r.json();
    expect(Array.isArray(corps.demandes)).toBe(true);
    expect(corps.demandes.length).toBeGreaterThanOrEqual(1);
    expect(corps.demandes[0].statut).toBe("recue");
  });

  it("traitement DG : en_cours → traitee → publiee ; rejet avec motif ; id inconnu404", async () => {
    const liste = await (await droitGET(requete("GET", "/api/droit-de-reponse", { token: tokDG }))).json();
    const id = liste.demandes[0].id as string;

    const e1 = await droitPATCH(
      requete("PATCH", `/api/droit-de-reponse/${id}`, { token: tokDG, corps: { statut: "en_cours" } }),
      { params: Promise.resolve({ id }) },
    );
    expect(e1.status).toBe(200);
    expect((await e1.json()).demande.statut).toBe("en_cours");

    // journaliste : refusé
    expect(
      (
        await droitPATCH(
          requete("PATCH", `/api/droit-de-reponse/${id}`, { token: tokJ1, corps: { statut: "traitee" } }),
          { params: Promise.resolve({ id }) },
        )
      ).status,
    ).toBe(403);

    // publiee sans réponse →400 (contrainte + Zod)
    expect(
      (
        await droitPATCH(
          requete("PATCH", `/api/droit-de-reponse/${id}`, { token: tokDG, corps: { statut: "publiee" } }),
          { params: Promise.resolve({ id }) },
        )
      ).status,
    ).toBe(400);

    const rep = "La direction donne suite à votre demande et publie la réponse ci-dessous.";
    const e2 = await droitPATCH(
      requete("PATCH", `/api/droit-de-reponse/${id}`, {
        token: tokDG,
        corps: { statut: "publiee", reponse_publiee: rep },
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(e2.status).toBe(200);
    const maj = (await e2.json()).demande;
    expect(maj.statut).toBe("publiee");
    expect(maj.reponse_publiee).toBe(rep);
    expect(maj.traite_le).toBeTruthy();

    // id inconnu →404
    const idInconnu = "00000000-0000-4000-8000-000000000000";
    expect(
      (
        await droitPATCH(
          requete("PATCH", `/api/droit-de-reponse/${idInconnu}`, {
            token: tokDG,
            corps: { statut: "en_cours" },
          }),
          { params: Promise.resolve({ id: idInconnu }) },
        )
      ).status,
    ).toBe(404);

    // rejet avec motif sur une autre demande
    const autre = await droitPOST(
      requete("POST", "/api/droit-de-reponse", { corps: corpsValide(), ip: "ip-dr-rejet" }),
    );
    expect(autre.status).toBe(201);
    const liste2 = await (await droitGET(requete("GET", "/api/droit-de-reponse", { token: tokDG }))).json();
    const cible = liste2.demandes.find((d: { texte_demande: string }) =>
      d.texte_demande.includes("rectification"),
    ) as { id: string };
    const rej = await droitPATCH(
      requete("PATCH", `/api/droit-de-reponse/${cible.id}`, {
        token: tokDG,
        corps: { statut: "rejettee", motif_rejet: "hors délai" },
      }),
      { params: Promise.resolve({ id: cible.id }) },
    );
    expect(rej.status).toBe(200);
    expect((await rej.json()).demande.motif_rejet).toBe("hors délai");
  });
});

describe("API newsletter (double opt-in)", () => {
  it("inscription →201 avec lien ; doublon idempotent ; honeypot ignoré", async () => {
    const email = `lectrice-${Date.now()}@example.org`;
    const r = await newsletterPOST(
      requete("POST", "/api/newsletter/subscribe", { corps: { email }, ip: "nl-1" }),
    );
    expect(r.status).toBe(201);
    const corps = await r.json();
    expect(corps.inscrit).toBe(true);
    expect(corps.lien_confirmation).toContain("token=");

    // même e-mail → réponse identique, une seule ligne
    const r2 = await newsletterPOST(
      requete("POST", "/api/newsletter/subscribe", { corps: { email }, ip: "nl-2" }),
    );
    expect(r2.status).toBe(201);
    const lignes = await superQ<{ n: string }>(
      DB,
      `SELECT count(*)::text AS n FROM newsletter_abonnes WHERE email = $1`,
      [email.toLowerCase()],
    );
    expect(lignes[0].n).toBe("1");

    // honeypot : faux succès, aucune ligne
    const avant = await superQ<{ n: string }>(DB, `SELECT count(*)::text AS n FROM newsletter_abonnes`);
    await newsletterPOST(
      requete("POST", "/api/newsletter/subscribe", { corps: { email: "robot@tld.io", site: "x" }, ip: "nl-hp" }),
    );
    const apres = await superQ<{ n: string }>(DB, `SELECT count(*)::text AS n FROM newsletter_abonnes`);
    expect(apres[0].n).toBe(avant[0].n);

    // e-mail invalide →400
    expect(
      (await newsletterPOST(
        requete("POST", "/api/newsletter/subscribe", { corps: { email: "pas-un-email" }, ip: "nl-v" }),
      )).status,
    ).toBe(400);

    // stockage : en_attente + jeton
    const row = await superQ<{ statut: string; token: string }>(
      DB,
      `SELECT statut, token FROM newsletter_abonnes WHERE email = $1`,
      [email.toLowerCase()],
    );
    expect(row[0].statut).toBe("en_attente");
    expect(row[0].token.length).toBeGreaterThanOrEqual(20);
  });

  it("quota5/h →429 à la6ᵉ inscription", async () => {
    const ip = `nl-q-${Date.now()}`;
    for (let i = 0; i < 5; i++) {
      const r = await newsletterPOST(
        requete("POST", "/api/newsletter/subscribe", { corps: { email: `q${i}-${Date.now()}@example.org` }, ip }),
      );
      expect(r.status).toBe(201);
    }
    const sixieme = await newsletterPOST(
      requete("POST", "/api/newsletter/subscribe", { corps: { email: `q5-${Date.now()}@example.org` }, ip }),
    );
    expect(sixieme.status).toBe(429);
  });

  it("confirmation → confirme ; jeton invalide →400 ; re-confirmation →400", async () => {
    const email = `conf-${Date.now()}@example.org`;
    const r = await newsletterPOST(
      requete("POST", "/api/newsletter/subscribe", { corps: { email }, ip: "nl-c" }),
    );
    const lien = new URL((await r.json()).lien_confirmation as string);
    const token = lien.searchParams.get("token")!;

    const ok = await confirmGET(requete("GET", `/api/newsletter/confirm?token=${token}`));
    expect(ok.status).toBe(200);
    expect((await ok.json()).confirme).toBe(true);

    const row = await superQ<{ statut: string; confirme_le: Date }>(
      DB,
      `SELECT statut, confirme_le FROM newsletter_abonnes WHERE email = $1`,
      [email],
    );
    expect(row[0].statut).toBe("confirme");
    expect(row[0].confirme_le).toBeTruthy();

    expect((await confirmGET(requete("GET", "/api/newsletter/confirm?token=invalidetokeninvalidetok"))).status).toBe(400);
    expect((await confirmGET(requete("GET", `/api/newsletter/confirm?token=${token}`))).status).toBe(400);
  });

  it("désabonnement en un clic (idempotent)", async () => {
    const email = `desab-${Date.now()}@example.org`;
    const r = await newsletterPOST(
      requete("POST", "/api/newsletter/subscribe", { corps: { email }, ip: "nl-d" }),
    );
    const token = new URL((await r.json()).lien_confirmation as string).searchParams.get("token")!;
    await confirmGET(requete("GET", `/api/newsletter/confirm?token=${token}`));

    const d1 = await unsubscribeGET(requete("GET", `/api/newsletter/unsubscribe?token=${token}`));
    expect(d1.status).toBe(200);
    expect((await d1.json()).desabonne).toBe(true);

    const d2 = await unsubscribeGET(requete("GET", `/api/newsletter/unsubscribe?token=${token}`));
    expect(d2.status).toBe(200);

    const row = await superQ<{ statut: string }>(
      DB,
      `SELECT statut FROM newsletter_abonnes WHERE email = $1`,
      [email],
    );
    expect(row[0].statut).toBe("desabonne");
  });
});
