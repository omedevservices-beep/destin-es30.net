// =====================================================================
// Contrôle d'origine des requêtes publiques sensibles (compteur de vues,
// commentaires des visiteurs) : seule une page de CE site peut les
// envoyer. Un script lancé depuis un autre site ou en ligne de commande
// sans en-têtes de navigateur est refusé.
// =====================================================================

/** Vrai si la requête vient d'une page de ce site (et non d'un autre site). */
export function provientDuSite(requete: Request): boolean {
  // En-tête posé par le navigateur lui-même, non modifiable par une page
  const site = requete.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  // Navigateurs plus anciens : comparaison de l'en-tête Origin
  const origine = requete.headers.get("origin");
  if (!origine) return false;
  try {
    const hote = new URL(origine).host;
    return hote === new URL(requete.url).host || hote === requete.headers.get("host");
  } catch {
    return false;
  }
}
