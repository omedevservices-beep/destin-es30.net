// =====================================================================
// Suppression définitive d'un article depuis l'espace rédaction
// (liste, éditeur, tableau de bord) : une seule fonction, une seule
// confirmation, le même message partout.
// Côté serveur : DELETE /api/articles/[slug] → RPC supprimer_article(),
// réservée au directeur général et inscrite au journal (migration 0023).
// =====================================================================
import { appelAPI } from "@/lib/client-api";
import { STATUT_LABEL } from "@/lib/store";
import type { StatutArticle } from "@/lib/types";

/**
 * Demande confirmation puis supprime l'article.
 * Renvoie true si l'article a été supprimé ; sinon affiche la raison via `afficher`.
 */
export async function supprimerArticle(
  article: { slug: string; titre: string; statut: StatutArticle },
  afficher: (message: string) => void,
): Promise<boolean> {
  const enLigne = article.statut === "publie";
  const message =
    `Supprimer définitivement « ${article.titre} » (${STATUT_LABEL[article.statut] ?? article.statut}) ?\n\n` +
    (enLigne ? "Il disparaîtra immédiatement du site public.\n" : "") +
    "Ses commentaires et son historique seront effacés. La suppression reste inscrite au journal.\n" +
    "Cette action est irréversible.";
  if (!window.confirm(message)) return false;

  const r = await appelAPI(`/api/articles/${encodeURIComponent(article.slug)}`, { method: "DELETE" }, false);
  if (!r.ok) {
    afficher(r.message);
    return false;
  }
  afficher("Article supprimé définitivement");
  return true;
}
