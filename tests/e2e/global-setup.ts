// =====================================================================
// Global setup Playwright : cast de comptes de test (direction,
// rédaction, journaliste…). La base elle-même est provisionnée PAR LA
// COMMANDE DU WEBSERVER (scripts/prep-e2e.mjs) — Playwright démarre le
// serveur AVANT ce hook, un drop ici casserait les connexions en vol.
// =====================================================================
import { creerArticle } from "../helpers/db";
import { creerCast } from "../helpers/fixtures";

export const BASE_E2E = "destinees30_e2e";

export default async function globalSetup(): Promise<void> {
  process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:5433/${BASE_E2E}`;
  const cast = await creerCast(BASE_E2E);
  // un article PUBLIÉ : l'accueil doit afficher de vrais liens /article/…
  await creerArticle(BASE_E2E, {
    slug: "article-e2e-publie",
    auteurId: cast.dg.id,
    rubriqueSlug: "politique",
    statut: "publie",
    publieLe: new Date(),
    titre: "Article publié de test E2E",
    chapo: "Chapô de l'article publié pour les tests de parcours.",
  });
  console.log(`[global-setup] cast + article publié E2E prêt à ${new Date().toISOString()}`);
}
