// =====================================================================
// Liste complète des articles pour le back-office.
// L'API renvoie 50 articles au plus par page, les publiés d'abord : ne lire
// que la première page cachait les brouillons dès le 50e article publié
// (constaté le 2026-12-31 : compteur à 2, liste vide).
// =====================================================================
import { appelAPI } from "./client-api";
import type { ArticleListe } from "./store";

/** Maximum accepté par l'API (schemaPagination). */
const PAR_PAGE = 50;
/** Dernière page acceptée par l'API. */
const PAGE_MAX = 500;

/** Tous les articles visibles par le compte connecté, ou le message d'erreur. */
export async function chargerTousLesArticles(): Promise<{ ok: true; articles: ArticleListe[] } | { ok: false; message: string }> {
  // Par identifiant : un article créé pendant la lecture décale les pages
  const articles = new Map<string, ArticleListe>();
  for (let page = 1; page <= PAGE_MAX; page++) {
    const r = await appelAPI<{ articles: ArticleListe[] }>(`/api/articles?limite=${PAR_PAGE}&page=${page}`, {}, false);
    if (!r.ok) return { ok: false, message: r.message };
    for (const a of r.corps.articles) articles.set(a.id, a);
    if (r.corps.articles.length < PAR_PAGE) break;
  }
  return { ok: true, articles: [...articles.values()] };
}
