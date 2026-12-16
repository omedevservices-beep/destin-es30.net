// =====================================================================
// Compteur de vues fiable — logique serveur (durcissement 16/12/2026).
//
// Une vue n'est comptée que si :
//  1. la page de l'article a été réellement servie : elle porte un jeton
//     signé (HMAC) lié au slug et à l'heure d'affichage ;
//  2. le lecteur est resté au moins DELAI_MIN_MS sur la page (le jeton
//     est refusé s'il revient trop tôt) et au plus DUREE_MAX_MS ;
//  3. le navigateur n'est pas un robot déclaré ;
//  4. ce visiteur n'a pas déjà été compté aujourd'hui pour cet article
//     (dédoublonnage en base, table vues_uniques — migration 0026).
// L'empreinte du visiteur est un HMAC (secret serveur + IP + navigateur +
// jour) : l'adresse IP n'est jamais stockée en clair.
// Sans secret VUES_SECRET, rien n'est compté (échec fermé).
// =====================================================================
import { createHmac, timingSafeEqual } from "node:crypto";

/** Lecture minimale avant qu'une vue compte (5 secondes). */
export const DELAI_MIN_MS = 5_000;
/** Validité maximale d'un jeton de page (2 heures). */
export const DUREE_MAX_MS = 2 * 60 * 60 * 1000;

/** Robots, aspirateurs et clients en ligne de commande connus. */
const RE_ROBOT =
  /bot|crawl|spider|slurp|scrap|fetch|preview|headless|phantom|puppeteer|playwright|selenium|lighthouse|pagespeed|curl|wget|python|httpclient|okhttp|axios|node-fetch|undici|go-http|java\/|libwww|facebookexternalhit|whatsapp|telegram/i;

/** Secret de signature ; null si absent ou trop court (comptage désactivé). */
function secret(): string | null {
  const s = process.env.VUES_SECRET ?? "";
  return s.length >= 32 ? s : null;
}

function hmac(cle: string, donnees: string): string {
  return createHmac("sha256", cle).update(donnees).digest("hex");
}

/** Vrai si l'agent utilisateur est vide, démesuré ou déclare un robot. */
export function estRobot(agent: string | null): boolean {
  if (!agent || agent.length < 10 || agent.length > 512) return true;
  return RE_ROBOT.test(agent);
}

/** Jeton de page pour un article affiché maintenant ; null si comptage désactivé. */
export function jetonVue(slug: string, instant: number = Date.now()): { jeton: string; t: number } | null {
  const s = secret();
  if (!s) return null;
  return { jeton: hmac(s, `vue|${slug}|${instant}`), t: instant };
}

/**
 * Vérifie un jeton reçu du navigateur.
 * Renvoie "ok", "trop_tot" (lecture < 5 s), "expire" ou "invalide".
 */
export function verifierJeton(
  slug: string,
  jeton: string,
  t: number,
  maintenant: number = Date.now(),
): "ok" | "trop_tot" | "expire" | "invalide" {
  const s = secret();
  if (!s || !/^[0-9a-f]{64}$/.test(jeton) || !Number.isSafeInteger(t)) return "invalide";
  const attendu = Buffer.from(hmac(s, `vue|${slug}|${t}`), "hex");
  const recu = Buffer.from(jeton, "hex");
  // Comparaison à temps constant (pas d'indice exploitable par chronométrage)
  if (attendu.length !== recu.length || !timingSafeEqual(attendu, recu)) return "invalide";
  const age = maintenant - t;
  if (age < DELAI_MIN_MS) return "trop_tot";
  if (age > DUREE_MAX_MS) return "expire";
  return "ok";
}

/** Empreinte anonyme du visiteur pour la journée (HMAC hexadécimal, 64 car.). */
export function empreinteVisiteur(ip: string, agent: string, jour: string): string | null {
  const s = secret();
  if (!s) return null;
  return hmac(s, `visiteur|${ip}|${agent}|${jour}`);
}
