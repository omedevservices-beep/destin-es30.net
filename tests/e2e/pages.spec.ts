// =====================================================================
// E2E — « écrans vérifiés » (critère DoD) :
//   · tous les écrans publics répondent et affichent du contenu réel
//   · PWA : manifeste + service worker + icône servis
//   · flux admin : /admin → connexion locale (compte de test) →
//     tableau de bord + écrans de gestion, sans texte de remplissage
//   · aucun bouton/état « bientôt / simulé / à venir » sur les écrans
// =====================================================================
import { expect, test, type Page } from "@playwright/test";

const MOTS_FANTOME = ["bientôt disponible", "à venir", "en cours de construction", "fonctionnalité simulée"];

async function sansContenuDeRemplissage(page: Page): Promise<void> {
  const corps = (await page.locator("body").innerText()).toLowerCase();
  for (const mot of MOTS_FANTOME) {
    expect(corps, `texte fantôme « ${mot} » sur ${page.url()}`).not.toContain(mot);
  }
}

test.describe("Écrans publics", () => {
  const ecrans: Array<[string, string]> = [
    ["/", "DESTINÉES30"],
    ["/a-propos", ""],
    ["/charte", ""],
    ["/contact", ""],
    ["/droit-de-reponse", ""],
    ["/mentions-legales", ""],
    ["/connexion", ""],
    ["/recherche", ""],
    ["/rubrique/politique", ""],
  ];

  for (const [url, marque] of ecrans) {
    test(`écran public ${url} :200 + contenu réel`, async ({ page }) => {
      const rep = await page.goto(url);
      expect(rep?.status()).toBe(200);
      await expect(page.locator("body")).not.toBeEmpty();
      if (marque) await expect(page.getByText(marque, { exact: false }).first()).toBeVisible();
      await sansContenuDeRemplissage(page);
    });
  }

  test("article publié réel : page accessible depuis l'accueil", async ({ page }) => {
    await page.goto("/");
    const lien = page.locator('a[href*="/article/"]').first();
    // dev froid : compilation à la volée → marges généreuses
    await expect(lien).toBeVisible({ timeout: 20_000 });
    await lien.click();
    await expect(page).toHaveURL(/\/article\//, { timeout: 60_000 });
    await expect(page.locator("article, main").first()).not.toBeEmpty({ timeout: 20_000 });
  });
});

test.describe("PWA — manifeste, service worker, icône", () => {
  test("manifest.webmanifest servi + JSON valide + start_url", async ({ request }) => {
    const rep = await request.get("/manifest.webmanifest");
    expect(rep.ok()).toBeTruthy();
    const man = await rep.json();
    expect(man.name || man.short_name).toContain("DESTINÉES30");
    expect(man.start_url).toBe("/");
    expect(Array.isArray(man.icons)).toBe(true);
    expect(man.icons.length).toBeGreaterThan(0);
  });

  test("sw.js servi + gère push et notificationclick", async ({ request }) => {
    const rep = await request.get("/sw.js");
    expect(rep.ok()).toBeTruthy();
    const sw = await rep.text();
    expect(sw).toContain("push");
    expect(sw).toContain("notificationclick");
  });

  test("icône + robots + rss + sitemap servis", async ({ request }) => {
    for (const url of ["/icon.svg", "/robots.txt", "/rss.xml", "/sitemap.xml"]) {
      const rep = await request.get(url);
      expect(rep.ok(), `${url} devrait répondre2xx`).toBeTruthy();
    }
  });
});

test.describe("Espace admin — connexion locale et écrans réels", () => {
  test("sans session → /admin/connexion ; DG → tableau de bord + écrans", async ({ page }) => {
    // dev froid : ce test enchaîne plusieurs écrans admin qui compilent chacun —
    // budget large, sans dépendre d'un `.next` préchauffé.
    test.setTimeout(900_000);
    //1. redirection vers la connexion (dev froid : marge)
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/connexion/, { timeout: 120_000 });

    //2. connexion locale (compte de test du provisioning e2e)
    await page.getByLabel(/e-?mail/i).fill("dg@test.local");
    await page.getByLabel(/mot de passe/i).fill("MotDePasse123");
    await page.getByRole("button", { name: /se connecter/i }).click();
    await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
    await expect(page.getByText(/tableau de bord|bonjour|directeur/i).first()).toBeVisible();

    //3. écrans de gestion, un par un
    const ecrans: Array<[string, RegExp]> = [
      ["/admin/articles", /article/i],
      ["/admin/articles/nouveau", /nouvel? article|créer|titre/i],
      ["/admin/commentaires", /commentaire/i],
      ["/admin/push", /push|notification/i],
      ["/admin/utilisateurs", /utilisateur|compte/i],
      ["/admin/audit", /journal|audit|activité/i],
    ];
    for (const [url, marque] of ecrans) {
      const rep = await page.goto(url);
      expect(rep?.status(), `${url} devrait répondre200`).toBe(200);
      await expect(page.locator("main, body").first()).not.toBeEmpty();
      // Navigation admin peut prendre du temps en clean-room froide.
      // La page de création expose un h1 distinct ; le locator générique
      // getByText était ambigu et intermittent dans cette UI.
      const marquePage = url === "/admin/articles/nouveau"
        ? page.getByRole("heading", { name: /nouvel article/i })
        : page.getByText(marque).first();
      await expect(marquePage, `marque absente sur ${url}`).toBeVisible({ timeout: 60_000 });
      await sansContenuDeRemplissage(page);
    }

    //4. déconnexion → retour /admin/connexion
    await page.goto("/admin");
    const deconnexion = page.getByRole("button", { name: /déconnexion/i }).or(
      page.getByRole("link", { name: /déconnexion/i }),
    );
    await deconnexion.first().click();
    await expect(page).toHaveURL(/\/admin\/connexion/, { timeout: 60_000 });
  });

  test("échec de connexion → message d'erreur (pas de redirection silencieuse)", async ({ page }) => {
    await page.goto("/admin/connexion");
    await page.getByLabel(/e-?mail/i).fill("dg@test.local");
    await page.getByLabel(/mot de passe/i).fill("MauvaisMotDePasse");
    await page.getByRole("button", { name: /se connecter/i }).click();
    await expect(page.getByText(/incorrect|invalide|refusé|erreur/i).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page).toHaveURL(/\/admin\/connexion/);
  });
});

test.describe("Espace lecteur — inscription et dépôt de commentaire", () => {
  test("page /connexion : formulaire réel puis identification", async ({ page }) => {
    await page.goto("/connexion");
    await expect(page.getByRole("button", { name: /se connecter|connexion/i }).first()).toBeVisible();
    await sansContenuDeRemplissage(page);

    await page.getByLabel(/e-?mail/i).fill("lec@test.local");
    await page.getByLabel(/mot de passe/i).fill("MotDePasse123");
    await page.getByRole("button", { name: /se connecter|connexion/i }).click();
    // retour sur le site (redirection après connexion) + session réelle
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/, { timeout: 60_000 });
    const token = await page.evaluate(() => localStorage.getItem("d30_token"));
    expect(token).toBeTruthy();
  });

  test("page contact : formulaire avec champs réels (aucun bouton fantôme)", async ({ page }) => {
    await page.goto("/contact");
    await expect(page.getByLabel(/nom/i).first()).toBeVisible();
    await expect(page.getByLabel(/e-?mail/i).first()).toBeVisible();
    await expect(page.getByLabel(/message/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /envoyer/i }).first()).toBeVisible();
    await sansContenuDeRemplissage(page);
  });
});
