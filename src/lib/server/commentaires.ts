// =====================================================================
// Commentaires ouverts à tous — protections côté serveur (16/12/2026).
//
//  · jeton de formulaire signé (HMAC) délivré avec la page de l'article :
//    prouve que le formulaire a été affiché par le site, et impose un
//    délai minimal avant l'envoi (un robot qui poste instantanément est
//    refusé) ;
//  · empreinte anonyme du visiteur (HMAC de l'IP et du navigateur) : sert
//    aux quotas, aux doublons et au bannissement, sans jamais stocker
//    l'adresse IP en clair.
// Secret partagé avec le compteur de vues (VUES_SECRET), avec séparation
// de domaine : un jeton de vue ne vaut jamais jeton de commentaire.
// Sans secret, le dépôt des visiteurs est refusé (échec fermé).
// =====================================================================
import { createHmac, timingSafeEqual } from "node:crypto";

/** Délai minimal entre l'affichage du formulaire et l'envoi (3 s). */
export const DELAI_FORMULAIRE_MS = 3_000;
/** Validité d'un jeton de formulaire (6 heures de lecture). */
export const VALIDITE_FORMULAIRE_MS = 6 * 60 * 60 * 1000;

function secret(): string | null {
  const s = process.env.VUES_SECRET ?? "";
  return s.length >= 32 ? s : null;
}

function hmac(cle: string, donnees: string): string {
  return createHmac("sha256", cle).update(donnees).digest("hex");
}

/** Jeton du formulaire de commentaire pour un article affiché maintenant. */
export function jetonCommentaire(slug: string, instant: number = Date.now()): { jeton: string; t: number } | null {
  const s = secret();
  if (!s) return null;
  return { jeton: hmac(s, `commentaire|${slug}|${instant}`), t: instant };
}

/** Vérifie le jeton : "ok", "trop_tot", "expire" ou "invalide". */
export function verifierJetonCommentaire(
  slug: string,
  jeton: string | undefined,
  t: number | undefined,
  maintenant: number = Date.now(),
): "ok" | "trop_tot" | "expire" | "invalide" {
  const s = secret();
  if (!s || !jeton || !/^[0-9a-f]{64}$/.test(jeton) || !Number.isSafeInteger(t)) return "invalide";
  const attendu = Buffer.from(hmac(s, `commentaire|${slug}|${t}`), "hex");
  const recu = Buffer.from(jeton, "hex");
  // Comparaison à temps constant
  if (attendu.length !== recu.length || !timingSafeEqual(attendu, recu)) return "invalide";
  const age = maintenant - (t as number);
  if (age < DELAI_FORMULAIRE_MS) return "trop_tot";
  if (age > VALIDITE_FORMULAIRE_MS) return "expire";
  return "ok";
}

/**
 * Empreinte durable et anonyme d'un auteur (IP + navigateur), HMAC
 * hexadécimal de 64 caractères. Stable dans le temps (contrairement à
 * celle des vues) pour que le bannissement d'un visiteur tienne.
 */
export function empreinteAuteur(ip: string, agent: string): string | null {
  const s = secret();
  if (!s) return null;
  return hmac(s, `auteur|${ip}|${agent}`);
}
