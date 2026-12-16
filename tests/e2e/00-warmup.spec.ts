// =====================================================================
// WARM-UP (dev froid) — premier fichier exécuté (ordre alphabétique).
// Compile côté SERVEUR (RSC) et côté NAVIGATEUR (chunks d'hydration)
// toutes les routes clés de la suite, en ATTENDANT le chargement
// complet (networkidle) : sur filesystem lent, la compilation à la
// volée du bundle client peut prendre dizaines de secondes, sinon les
// premiers tests expirent pendant l'hydratation.
// =====================================================================
import { expect, test } from "@playwright/test";

const ROUTES = [
  "/",
  "/admin", // la garde de session déclenche la redirection → prouve l'hydratation
  "/admin/connexion",
  "/connexion",
  "/article/article-e2e-publie",
  "/rubrique/politique",
  "/recherche",
  "/contact",
  "/mentions-legales",
];

test("warm-up : compilation serveur + client des routes clés", async ({ page, request }) => {
  test.setTimeout(900_000);
  for (const route of ROUTES) {
    const reponse = await page.goto(route, { waitUntil: "load", timeout: 120_000 });
    expect(reponse?.status() ?? 0, `statut de ${route}`).toBeLessThan(500);
    // Laisse le bundle client finir de se charger et l'hydratation se faire.
    await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  }
  // Prouve que l'hydratation fonctionne : la garde admin redirige réellement.
  await page.goto("/admin", { waitUntil: "load", timeout: 120_000 });
  await expect(page).toHaveURL(/\/admin\/connexion/, { timeout: 120_000 });

  // Compile aussi les modules de routes API (le premier appel d'un POST
  // de la suite — connexion DG — expirait sinon pendant sa compilation).
  const apis = [
    "/api/auth/session",
    "/api/settings",
    "/api/articles?limite=1",
    "/api/rubriques",
    "/api/sous-rubriques",
    "/api/mots-cles",
    "/api/recherche?q=warm",
    "/api/comments?article=inexistant",
    "/api/stats",
    "/api/audit?limite=1",
    "/api/push/envois",
  ];
  for (const api of apis) {
    await request.get(api, { timeout: 60_000 }).catch(() => undefined);
  }
  // POST connexion : compile le handler (401/400 attendu, on ne teste pas l'auth ici).
  await request
    .post("/api/auth/connexion", { data: { email: "warm@up.invalid", mot_de_passe: "x" }, timeout: 60_000 })
    .catch(() => undefined);


});
