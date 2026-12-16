/* Utilitaires partagés (formatage fr-FR, lecture estimée, etc.) */

const MOIS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];

// Fuseau éditorial : heure de Kinshasa / Bandundu (UTC+1, sans heure d'été).
// Sans lui, l'heure affichée dépendrait du fuseau du serveur (UTC chez la
// plupart des hébergeurs) et différerait entre rendu serveur et navigateur.
export const FUSEAU_REDACTION = "Africa/Kinshasa";

/** Découpe une date ISO en parties (jour, mois, année, heure, minute) dans le fuseau de la rédaction. */
function parties(iso: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat("fr-FR", {
    timeZone: FUSEAU_REDACTION,
    day: "2-digit",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(fmt.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
}

/** 13 Déc 2026 */
export function formatDate(iso: string): string {
  const p = parties(iso);
  return `${p.day} ${MOIS[Number(p.month) - 1]} ${p.year}`;
}

/** 13 décembre 2026 */
export function formatDateLongue(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", {
    timeZone: FUSEAU_REDACTION,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Heure : 05:03 */
export function formatHeure(iso: string): string {
  const p = parties(iso);
  return `${p.hour}:${p.minute}`;
}

/** Temps de lecture estimé (~200 mots/min) */
export function tempsLecture(contenu: string[]): number {
  const mots = contenu.join(" ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(mots / 200));
}

/** Nombre de vues formaté : 1 113 */
export function formatVues(n: number): string {
  return n.toLocaleString("fr-FR");
}

/** Extrait pour méta / cartes */
export function extrait(texte: string, max = 150): string {
  if (texte.length <= max) return texte;
  return texte.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

/** Slugification simple (titres FR → URL) */
export function slugify(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
