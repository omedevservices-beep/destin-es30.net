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
