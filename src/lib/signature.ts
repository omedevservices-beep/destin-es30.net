/**
 * Signature publique des articles (décision du fondateur, 2026-12-25).
 *
 * Sur le site public, chaque article est signé « Rédaction », quel que soit le
 * compte qui l'a rédigé. Cette règle ne concerne QUE l'affichage : le compte
 * auteur (auteur_id), les profils et les comptes de la rédaction restent
 * inchangés en base, et l'administration continue d'afficher le vrai compte.
 */
export const SIGNATURE_PUBLIQUE = "Rédaction";

/** Nom de l'éditeur pour les données structurées (schema.org). */
export const SIGNATURE_STRUCTUREE = "Rédaction DESTINÉES30.NET";

/**
 * Règle unique de la signature publique (décision du fondateur, 2026-12-25) :
 * « By Rédaction » sur tous les articles, sans exception, SAUF une tribune
 * (type « opinion ») dont la signature nommée a été saisie et validée dans
 * l'éditeur (ex. Prince Kinana). Une signature saisie sur un article d'un
 * autre type (fait, analyse) reste en base mais n'est pas affichée.
 */
export function signatureAffichee<S extends { nom: string }>(type: string, signature: S | undefined): S | undefined {
  return type === "opinion" && signature?.nom?.trim() ? signature : undefined;
}

/**
 * Réponse publique des API : un visiteur non connecté ne reçoit jamais le nom
 * ni l'identifiant du compte qui a rédigé ou publié l'article.
 */
export function masquerCompteAuteur<T extends { auteur_nom?: unknown; auteur_id?: unknown }>(ligne: T): T {
  const { auteur_id: _id, ...reste } = ligne;
  void _id;
  return { ...reste, auteur_nom: SIGNATURE_PUBLIQUE } as T;
}

/**
 * Numéro de la rédaction, affiché à la fin de chaque article signé « Rédaction »
 * (demande du fondateur, 2026-12-25) : « Rédaction : +243822909799 ».
 * Forme internationale (E.164) pour le lien d'appel « tel: ».
 */
export const TELEPHONE_REDACTION = "+243822909799";
