// =====================================================================
// Règle commune (navigateur + serveur) pour l'adresse de la photo d'un
// article : une URL publique HTTP(S), ou un chemin du site lui-même
// (« /Assets/hero/… », « /uploads/medias/… »). Un seul fichier, pour que
// l'éditeur et l'API refusent exactement les mêmes valeurs.
// =====================================================================

/** Chemin interne au site : un seul « / » au début, sans « .. » ni caractère exotique. */
export const reCheminImage = /^\/(?!\/)(?!.*\.\.)[A-Za-z0-9._~%\/-]+$/;

/** Vrai si l'image est une URL HTTP(S) valide ou un chemin interne au site. */
export function imageAcceptee(valeur: string): boolean {
  if (reCheminImage.test(valeur)) return true;
  try {
    return /^https?:$/.test(new URL(valeur).protocol);
  } catch {
    return false;
  }
}

/**
 * Versions plus légères d'une image, pour l'attribut srcset : le navigateur
 * télécharge la plus petite suffisante (une vignette de 80 px n'a pas besoin
 * de la photo de 1 200 px).
 *  - visuels du site « /Assets/hero/heroN.webp » : copie 400 px « heroN-400.webp » ;
 *  - Hero « /Assets/hero/nouveau/hero-nX-<largeur>.webp » : copie « hero-nX-400.webp » ;
 *  - photos téléversées « …/medias/<nom>.webp » : miniature 400 px « …/medias/thumbs/<nom>.webp »
 *    produite à l'envoi par /api/media (largeur max de la principale : 1 600 px).
 * Renvoie undefined quand aucune variante n'est connue (l'image seule est utilisée).
 */
/**
 * `largeur` (facultative) : largeur réelle de la photo en pixels. Sans elle, une
 * photo de la médiathèque est annoncée à 1600 px (taille maximale du traitement) ;
 * une photo plus petite était alors crue plus grande qu'elle n'est, et le
 * navigateur l'affichait réduite en taille automatique (constaté le 2026-12-25 :
 * portrait 720 px affiché à 176 px de large).
 */
export function variantesImage(src: string, largeur?: number): string | undefined {
  const hero = /^(\/Assets\/hero\/hero\d+)\.webp$/.exec(src);
  if (hero) return `${hero[1]}-400.webp 400w, ${src} 1200w`;
  // Visuels du Hero « nouveau » : la largeur réelle est dans le nom (hero-n1-1080.webp)
  const heroNouveau = /^(\/Assets\/hero\/nouveau\/hero-n\d+)-(\d+)\.webp$/.exec(src);
  if (heroNouveau) return `${heroNouveau[1]}-400.webp 400w, ${src} ${heroNouveau[2]}w`;
  const media = /^(.*\/medias\/)(?!thumbs\/)([^/]+\.webp)$/.exec(src);
  if (media) {
    const reelle = largeur && largeur > 0 ? Math.round(largeur) : 1600;
    // Miniature : 400 px de large, ou la largeur de la photo si elle est plus petite
    return `${media[1]}thumbs/${media[2]} ${Math.min(400, reelle)}w, ${src} ${reelle}w`;
  }
  return undefined;
}
