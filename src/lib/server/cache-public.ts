// =====================================================================
// Cache des contenus PUBLICS (articles publiés, rubriques, fil « À la une »).
// Les lectures publiques sont gardées en cache serveur (étiquette unique
// ci-dessous) pour éviter un aller-retour vers la base à chaque clic ;
// toute écriture qui change ce que voit le public appelle
// invaliderContenuPublic() : la page suivante est servie à jour.
// =====================================================================
import { revalidateTag } from "next/cache";

/** Étiquette de cache commune à toutes les lectures publiques. */
export const TAG_CONTENU_PUBLIC = "contenu-public";

/** Durée de vie maximale d'une entrée (secondes) : filet de sécurité pour
 *  les publications programmées, qui ne passent par aucune route d'écriture. */
export const DUREE_CACHE_PUBLIC = 60;

/** Vide immédiatement le cache public (à appeler APRÈS une écriture réussie). */
export function invaliderContenuPublic(): void {
  // Hors du serveur Next (tests vitest), les primitives de cache n'existent pas.
  if (process.env.VITEST) return;
  try {
    revalidateTag(TAG_CONTENU_PUBLIC, { expire: 0 });
  } catch (e) {
    // Une invalidation manquée ne doit jamais faire échouer l'écriture :
    // le cache expirera de lui-même au bout de DUREE_CACHE_PUBLIC secondes.
    console.warn("invalidation du cache public impossible :", String(e));
  }
}
