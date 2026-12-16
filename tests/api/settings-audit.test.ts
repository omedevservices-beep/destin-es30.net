// =====================================================================
// INTÉGRATION API — module7 « Settings » + « Audit » + « Stats » +
// « Revalidate » + « flux publics » (RSS/sitemap/robots) + cron backup.
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { GET as settingsGET, PUT as settingsPUT } from "../../src/app/api/settings/route";
import { GET as auditGET } from "../../src/app/api/audit/route";
import { GET as statsGET } from "../../src/app/api/stats/route";
import { POST as revalidatePOST } from "../../src/app/api/revalidate/route";
import { POST as backupPOST } from "../../src/app/api/cron/backup/route";
import { GET as rssGET } from "../../src/app/rss.xml/route";
import sitemap from "../../src/app/sitemap";
import { GET as robotsGET } from "../../src/app/robots.txt/route";
import { superQ } from "../helpers/db";
import { articleDe, creerCast, type Cast } from "../helpers/fixtures";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";
process.env.REVALIDATE_SECRET = "test-revalidate-secret";
process.env.CRON_SECRET = "test-cron-secret";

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
  opts: { token?: string; corps?: unknown; entetes?: Record<string, string> } = {},
): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  for (const [k, v] of Object.entries(opts.entetes ?? {})) headers.set(k, v);
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

describe("API settings + audit + stats", () => {
  let cast: Cast;
  let tokDG: string;
  let tokJ1: string;

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokDG = await jeton(cast.dg.id);
    tokJ1 = await jeton(cast.j1.id);
  });

  it("settings GET public : seed lisible + cache5 min", async () => {
    const r = await settingsGET();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("max-age=300");
    const corps = await r.json();
    const cles = corps.reglages.map((x: { cle: string }) => x.cle);
    expect(cles).toContain("nom_media");
    expect(cles).toContain("newsletter_active");
    const nom = corps.reglages.find((x: { cle: string }) => x.cle === "nom_media");
    expect(nom.valeur).toBe("DESTINÉES30.NET");
  });

  it("settings PUT : anonyme401, journaliste403, DG upsert200, clé invalide400", async () => {
    expect(
      (await settingsPUT(requete("PUT", "/api/settings", { corps: { cle: "test_cle", valeur: 1 } }))).status,
    ).toBe(401);
    expect(
      (await settingsPUT(
        requete("PUT", "/api/settings", { token: tokJ1, corps: { cle: "test_cle", valeur: 1 } }),
      )).status,
    ).toBe(403);
    expect(
      (await settingsPUT(
        requete("PUT", "/api/settings", { token: tokDG, corps: { cle: "Cle Invalide!", valeur: 1 } }),
      )).status,
    ).toBe(400);
    expect(
      (await settingsPUT(requete("PUT", "/api/settings", { token: tokDG, corps: { cle: "test_cle" } }))).status,
    ).toBe(400);

    const ok = await settingsPUT(
      requete("PUT", "/api/settings", { token: tokDG, corps: { cle: "test_cle", valeur: { n: 42 } } }),
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).reglage.cle).toBe("test_cle");

    // upsert + lecture publique
    const ok2 = await settingsPUT(
      requete("PUT", "/api/settings", { token: tokDG, corps: { cle: "test_cle", valeur: { n: 43 } } }),
    );
    expect(ok2.status).toBe(200);
    const lecture = await settingsGET();
    const ligne = (await lecture.json()).reglages.find((x: { cle: string }) => x.cle === "test_cle");
    expect(ligne.valeur).toEqual({ n: 43 });
  });

  it("audit : anonyme401, journaliste403, direction filtre + pagination", async () => {
    expect((await auditGET(requete("GET", "/api/audit"))).status).toBe(401);
    expect((await auditGET(requete("GET", "/api/audit", { token: tokJ1 }))).status).toBe(403);

    // deux entrées injectées (superuser) pour le filtre
    await superQ(
      DB,
      `INSERT INTO audit_logs (acteur_id, acteur_role, action, cible_type, cible_id)
       VALUES ($1, 'directeur_general', 'test_alpha', 'article', 'aaa'),
              ($1, 'directeur_general', 'test_beta', 'article', 'bbb')`,
      [cast.dg.id],
    );

    const r = await auditGET(requete("GET", "/api/audit?action=test_alpha", { token: tokDG }));
    expect(r.status).toBe(200);
    const corps = await r.json();
    expect(corps.journaux).toHaveLength(1);
    expect(corps.journaux[0].action).toBe("test_alpha");

    // pagination par id décroissant
    const p1 = await (await auditGET(requete("GET", "/api/audit?limite=1", { token: tokDG }))).json();
    expect(p1.journaux).toHaveLength(1);
    expect(p1.suivant).toBeTruthy();
    const p2 = await (
      await auditGET(requete("GET", `/api/audit?limite=1&avant=${p1.suivant}`, { token: tokDG }))
    ).json();
    expect(p2.journaux).toHaveLength(1);
    expect(Number(p2.journaux[0].id)).toBeLessThan(Number(p1.suivant));

    // journal immuable : UPDATE rejeté même en superuser
    await expect(
      superQ(DB, `UPDATE audit_logs SET action = 'pirate' WHERE action = 'test_alpha'`),
    ).rejects.toThrow();
  });

  it("stats : journaliste403 (DROIT), direction200 avec le tableau complet", async () => {
    expect((await statsGET(requete("GET", "/api/stats", { token: tokJ1 }))).status).toBe(403);
    expect((await statsGET(requete("GET", "/api/stats"))).status).toBe(401);

    const r = await statsGET(requete("GET", "/api/stats", { token: tokDG }));
    expect(r.status).toBe(200);
    const stats = (await r.json()).stats;
    for (const cle of [
      "articles_publies",
      "brouillons",
      "vues_totales",
      "commentaires_en_attente",
      "abonnes_push",
      "envois_push",
      "top_rubriques",
      "newsletter_abonnes",
    ]) {
      expect(stats).toHaveProperty(cle);
    }
    expect(Array.isArray(stats.top_rubriques)).toBe(true);
  });
});

describe("API revalidate + flux publics + cron backup", () => {
  let slugPublie: string;

  beforeAll(async () => {
    const cast = await creerCast(DB);
    const idPublie = await articleDe(DB, cast.j1, { statut: "publie", rubrique: "sante" });
    const rows = await superQ<{ slug: string }>(DB, `SELECT slug FROM articles WHERE id = $1`, [idPublie]);
    slugPublie = rows[0].slug;
  });

  it("revalidate : secret exigé, puis invalide tags/paths ou valide", async () => {
    expect((await revalidatePOST(requete("POST", "/api/revalidate", { corps: { paths: ["/"] } }))).status).toBe(401);
    expect(
      (
        await revalidatePOST(
          requete("POST", "/api/revalidate", {
            corps: { paths: ["/"] },
            entetes: { "x-revalidate-secret": "mauvais" },
          }),
        )
      ).status,
    ).toBe(401);

    // corps vide →400 (Zod refine)
    expect(
      (
        await revalidatePOST(
          requete("POST", "/api/revalidate", { corps: {}, entetes: { "x-revalidate-secret": "test-revalidate-secret" } }),
        )
      ).status,
    ).toBe(400);

    const ok = await revalidatePOST(
      requete("POST", "/api/revalidate", {
        corps: { paths: ["/", `/article/${slugPublie}`], tags: ["articles"] },
        entetes: { "x-revalidate-secret": "test-revalidate-secret" },
      }),
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).revalide).toBe(true);
  });

  it("rss.xml : flux20 articles publiés depuis la base", async () => {
    const r = await rssGET();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/rss+xml");
    expect(r.headers.get("cache-control")).toContain("max-age=900");
    const xml = await r.text();
    expect(xml).toContain("<rss");
    expect(xml).toContain("<title>DESTINÉES30.NET</title>");
    expect(xml).toContain(`<guid isPermaLink="true">`);
    expect(xml).toContain("/article/");
    expect(xml).toContain("<item>");
  });

  it("sitemap.xml : articles + rubriques ; robots.txt : sitemap déclaré", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.endsWith(`/article/${slugPublie}`))).toBe(true);
    expect(urls.some((u) => u.endsWith("/rubrique/politique"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/contact"))).toBe(true);

    const rb = await robotsGET();
    expect(rb.status).toBe(200);
    const texte = await rb.text();
    expect(texte).toContain("User-agent: *");
    expect(texte).toContain("Disallow: /admin");
    expect(texte).toContain("Sitemap: ");
    expect(texte).toContain("/sitemap.xml");
  });

  it("cron backup : secret exigé puis501 — pg_dump n'est JAMAIS lancé depuis l'API", async () => {
    const { existsSync, readdirSync } = await import("node:fs");
    const dossier = "/tmp/destinees30-backups-test";
    const avant = existsSync(dossier) ? readdirSync(dossier).sort() : [];

    const sansSecret = await backupPOST(requete("POST", "/api/cron/backup", { corps: {} }));
    expect(sansSecret.status).toBe(401);

    const r = await backupPOST(
      requete("POST", "/api/cron/backup", { corps: {}, entetes: { "x-cron-secret": "test-cron-secret" } }),
    );
    expect(r.status).toBe(501); // sauvegarde externalisée (Supabase / GitHub Actions)
    const corps = await r.json();
    expect(corps.sauvegarde).toBe(false);
    expect(corps.code).toBe("SAUVEGARDE_DEPLACEE");
    expect(corps["procédure"].join(" ")).toContain(".github/workflows/backup.yml");

    // la route n'a écrit AUCUN fichier (aucun pg_dump lancé)
    const apres = existsSync(dossier) ? readdirSync(dossier).sort() : [];
    expect(apres).toEqual(avant);
  });
});
