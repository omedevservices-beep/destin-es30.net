// =====================================================================
// Corps d'un article : format stocké, lecture publique et saisie dans
// l'éditeur. Module partagé (navigateur + serveur + tests) pour que
// l'éditeur, l'API et la page publique appliquent EXACTEMENT les mêmes
// règles.
//
// Format stocké (colonne jsonb `articles.contenu`, compatible avec
// l'existant — aucune migration) :
//   {
//     type: "doc",
//     content: [
//       { type: "paragraph", content: [{ type: "text", text }] },      // existant
//       { type: "citation", attrs: { auteur?, fonction? },
//         content: [{ type: "text", text }] },                          // nouveau
//       { type: "photo", attrs: { numero: 2 | 3 | 4 } },                // nouveau
//     ],
//     attrs: { photos: [{ url, alt, legende?, credit? }, …],            // nouveau
//              signature?: { nom, fonction? },  // tribune / opinion signée
//              lieu?: "Kinshasa" },             // localisation éditoriale
//   }
//   Nœuds de mise en forme (2026-12-25, tribunes) — format TipTap standard :
//     { type: "heading", attrs: { level: 2 }, content: [texte] }   intertitre
//     { type: "bulletList", content: [listItem…] }                  liste à puces
//     { type: "horizontalRule" }                                     séparation
//     paragraphe dont tout le texte porte la marque « bold »         texte en exergue
//  - la photo 1 reste la « photo à la une » (colonnes image_url, image_alt,
//    legende, credit) : les anciens articles s'affichent comme avant ;
//  - attrs.photos contient les photos 2, 3 et 4 (3 au maximum) ;
//  - un nœud « photo » place la photo N à cet endroit du texte ; une photo
//    non placée rejoint la composition en tête d'article.
//
// Saisie dans l'éditeur (zone de texte, paragraphes séparés par une ligne
// vide) :
//   > Texte exact de la déclaration
//   > — Nom de la personne, fonction        ← ligne facultative
//   [photo 2]                               ← place la photo 2 ici
//   ## Intertitre                           ← intertitre
//   - élément 1 / - élément 2               ← liste à puces (toutes les lignes en « - »)
//   ---                                     ← séparation entre deux parties
//   **Texte en exergue**                    ← paragraphe mis en valeur
// =====================================================================
import { imageAcceptee } from "./images";

/** Nombre maximal de photos par article (photo à la une comprise). */
export const PHOTOS_MAX = 4;
/** Photos supplémentaires possibles (photos 2 à 4). */
export const PHOTOS_SUPPLEMENTAIRES_MAX = PHOTOS_MAX - 1;

/** Photo supplémentaire d'un article. */
export interface PhotoArticle {
  url: string;
  alt: string;
  legende?: string;
  credit?: string;
  /** Dimensions réelles (pixels), ajoutées à la lecture depuis la table medias ;
   *  jamais enregistrées dans le contenu de l'article. */
  largeur?: number;
  hauteur?: number;
}

/** Bloc du corps tel qu'il est affiché, dans l'ordre de lecture. */
export type BlocArticle =
  | { type: "paragraphe"; texte: string; emphase?: boolean }
  | { type: "intertitre"; texte: string }
  | { type: "liste"; elements: string[] }
  | { type: "separateur" }
  | { type: "citation"; texte: string; auteur?: string; fonction?: string }
  | { type: "photo"; numero: number };

/** Corps lu et nettoyé : blocs dans l'ordre + photos supplémentaires valides. */
export interface CorpsArticle {
  blocs: BlocArticle[];
  photos: PhotoArticle[];
  /** Signature personnelle (tribune, opinion) ; absente = « Rédaction » */
  signature?: SignatureArticle;
  /** Localisation éditoriale (ex. « Kinshasa ») */
  lieu?: string;
}

/** Signature d'un auteur extérieur (tribune, opinion). */
export interface SignatureArticle {
  nom: string;
  fonction?: string;
}

/** Informations d'article rangées dans le contenu (sans migration de base). */
export interface MetaArticle {
  signature?: SignatureArticle;
  lieu?: string;
}

/** Limites (mêmes valeurs à la lecture et au contrôle serveur). */
const SIGNATURE_NOM_MAX = 120;
const SIGNATURE_FONCTION_MAX = 160;
const LIEU_MAX = 80;

// ---------------------------------------------------------------------
// Petits utilitaires
// ---------------------------------------------------------------------
const estObjet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const texteDe = (v: unknown): string => (typeof v === "string" ? v : "");
/** Concatène le texte des enfants d'un nœud (format TipTap : [{ text }]). */
function texteDesEnfants(noeud: Record<string, unknown>): string {
  const enfants = noeud.content;
  if (!Array.isArray(enfants)) return "";
  return enfants.map((m) => (estObjet(m) ? texteDe(m.text) : "")).join("").trim();
}
/** Chaîne facultative nettoyée (vide → undefined), bornée en longueur. */
function facultatif(v: unknown, max: number): string | undefined {
  const t = texteDe(v).trim().slice(0, max);
  return t ? t : undefined;
}

/** Vrai si un paragraphe suit l'ancienne règle « citation » (commence par « ou "). */
export const estCitationHistorique = (p: string) => p.startsWith("« ") || p.startsWith('"');
/** Retire les guillemets d'ouverture/fermeture d'une citation historique. */
export const sansGuillemets = (p: string) => p.replace(/^[«"]\s*|\s*[»"]$/g, "").trim();

/**
 * Photos supplémentaires valides d'un contenu stocké : adresse acceptée par
 * la même règle que la photo à la une, texte alternatif ≥ 3 caractères,
 * 3 photos au plus. Les entrées invalides sont ignorées (jamais affichées).
 */
export function photosDe(contenu: unknown): PhotoArticle[] {
  if (!estObjet(contenu) || !estObjet(contenu.attrs) || !Array.isArray(contenu.attrs.photos)) return [];
  const photos: PhotoArticle[] = [];
  for (const p of contenu.attrs.photos) {
    if (!estObjet(p)) continue;
    const url = texteDe(p.url).trim();
    const alt = texteDe(p.alt).trim();
    if (!url || url.length > 2048 || !imageAcceptee(url) || alt.length < 3) continue;
    photos.push({ url, alt: alt.slice(0, 300), legende: facultatif(p.legende, 500), credit: facultatif(p.credit, 200) });
    if (photos.length === PHOTOS_SUPPLEMENTAIRES_MAX) break;
  }
  return photos;
}

/** Signature et localisation rangées dans le contenu (valeurs nettoyées, bornées). */
export function metaDe(contenu: unknown): MetaArticle {
  if (!estObjet(contenu) || !estObjet(contenu.attrs)) return {};
  const meta: MetaArticle = {};
  const sig = contenu.attrs.signature;
  if (estObjet(sig)) {
    const nom = facultatif(sig.nom, SIGNATURE_NOM_MAX);
    if (nom && nom.length >= 2) meta.signature = { nom, fonction: facultatif(sig.fonction, SIGNATURE_FONCTION_MAX) };
  }
  const lieu = facultatif(contenu.attrs.lieu, LIEU_MAX);
  if (lieu) meta.lieu = lieu;
  return meta;
}

/** Paragraphe TipTap entièrement en gras = texte en exergue. */
function estEnExergue(noeud: Record<string, unknown>): boolean {
  const enfants = Array.isArray(noeud.content) ? noeud.content.filter(estObjet) : [];
  return enfants.length > 0 && enfants.every((m) =>
    !texteDe(m.text).trim() || (Array.isArray(m.marks) && m.marks.some((k) => estObjet(k) && k.type === "bold")));
}

/** Éléments d'une liste TipTap (bulletList / orderedList → listItem → paragraph). */
function elementsDeListe(noeud: Record<string, unknown>): string[] {
  const items = Array.isArray(noeud.content) ? noeud.content.filter(estObjet) : [];
  return items
    .map((item) => (Array.isArray(item.content) ? item.content.filter(estObjet).map(texteDesEnfants).join(" ").trim() : ""))
    .filter(Boolean);
}

/**
 * Lit le corps stocké (TipTap, { blocs: [...] }, texte brut — mêmes formats
 * que la lecture historique) et renvoie les blocs dans l'ordre de lecture.
 *
 * Règle de citation historique conservée : le PREMIER paragraphe qui commence
 * par « devient la citation encadrée — mais il reste désormais À SA PLACE
 * dans le texte (avant : il était déplacé après le dernier paragraphe).
 */
export function lireCorps(contenu: unknown): CorpsArticle {
  const photos = photosDe(contenu);
  const meta = metaDe(contenu);
  const blocs: BlocArticle[] = [];
  if (!contenu) return { blocs, photos, ...meta };

  if (typeof contenu === "string") {
    const t = contenu.trim();
    if (t) blocs.push({ type: "paragraphe", texte: t });
  } else if (estObjet(contenu) && Array.isArray(contenu.content)) {
    // Numéros de photo déjà placés : chaque photo n'apparaît qu'une fois
    const placees = new Set<number>();
    for (const n of contenu.content) {
      if (!estObjet(n)) continue;
      if (n.type === "paragraph") {
        const t = texteDesEnfants(n);
        if (t) blocs.push(estEnExergue(n) ? { type: "paragraphe", texte: t, emphase: true } : { type: "paragraphe", texte: t });
      } else if (n.type === "heading") {
        const t = texteDesEnfants(n);
        if (t) blocs.push({ type: "intertitre", texte: t });
      } else if (n.type === "bulletList" || n.type === "orderedList") {
        const elements = elementsDeListe(n);
        if (elements.length) blocs.push({ type: "liste", elements });
      } else if (n.type === "horizontalRule") {
        // Pas de séparation en tête ni deux à la suite
        if (blocs.length && blocs[blocs.length - 1].type !== "separateur") blocs.push({ type: "separateur" });
      } else if (n.type === "citation") {
        const t = texteDesEnfants(n);
        const attrs = estObjet(n.attrs) ? n.attrs : {};
        if (t) blocs.push({ type: "citation", texte: t, auteur: facultatif(attrs.auteur, 160), fonction: facultatif(attrs.fonction, 200) });
      } else if (n.type === "photo") {
        const numero = estObjet(n.attrs) ? Number(n.attrs.numero) : NaN;
        // Photo N = photos[N - 2] ; un numéro sans photo valide est ignoré
        if (Number.isInteger(numero) && numero >= 2 && numero - 2 < photos.length && !placees.has(numero)) {
          placees.add(numero);
          blocs.push({ type: "photo", numero });
        }
      } else if (typeof n.text === "string") {
        // Nœud texte isolé (format toléré par la lecture historique)
        const t = n.text.trim();
        if (t) blocs.push({ type: "paragraphe", texte: t });
      }
    }
  } else if (estObjet(contenu) && Array.isArray(contenu.blocs)) {
    for (const b of contenu.blocs) {
      const t = texteDe(b).trim();
      if (t) blocs.push({ type: "paragraphe", texte: t });
    }
  } else if (estObjet(contenu) && typeof contenu.texte === "string") {
    const t = contenu.texte.trim();
    if (t) blocs.push({ type: "paragraphe", texte: t });
  }

  // Ancienne règle : seulement si l'article n'a AUCUNE citation explicite,
  // le premier paragraphe « … » devient la citation, à sa place.
  if (!blocs.some((b) => b.type === "citation")) {
    const i = blocs.findIndex((b) => b.type === "paragraphe" && estCitationHistorique(b.texte));
    if (i >= 0) {
      const b = blocs[i] as { type: "paragraphe"; texte: string };
      blocs[i] = { type: "citation", texte: sansGuillemets(b.texte) };
    }
  }
  return { blocs, photos, ...meta };
}

/** Numéros des photos placées dans le texte. */
export const photosPlacees = (blocs: BlocArticle[]) =>
  new Set(blocs.filter((b): b is { type: "photo"; numero: number } => b.type === "photo").map((b) => b.numero));

// ---------------------------------------------------------------------
// Éditeur : zone de texte ↔ contenu stocké
// ---------------------------------------------------------------------
const reMarqueurPhoto = /^\[photo\s+([2-4])\]$/i;
const reSignature = /^(?:—|–|--)\s*(.+)$/;

/** Ligne d'attribution « — Nom, fonction » d'une citation. */
function signatureCitation(auteur?: string, fonction?: string): string {
  if (!auteur && !fonction) return "";
  return `— ${[auteur, fonction].filter(Boolean).join(", ")}`;
}

/** Bloc de texte → nœud stocké. */
function noeudDe(bloc: string): Record<string, unknown> | null {
  const t = bloc.trim();
  if (!t) return null;
  const marqueur = reMarqueurPhoto.exec(t);
  if (marqueur) return { type: "photo", attrs: { numero: Number(marqueur[1]) } };
  // Séparation entre deux parties : « --- » seul
  if (/^-{3,}$/.test(t)) return { type: "horizontalRule" };
  // Intertitre : « ## Texte » sur une seule ligne
  const intertitre = /^##\s+(.+)$/.exec(t);
  if (intertitre && !t.includes("\n")) {
    return { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: intertitre[1].trim() }] };
  }
  // Texte en exergue : « **Texte** » (tout le paragraphe)
  const exergue = /^\*\*([\s\S]+)\*\*$/.exec(t);
  if (exergue && !exergue[1].includes("**")) {
    return { type: "paragraph", content: [{ type: "text", text: exergue[1].trim(), marks: [{ type: "bold" }] }] };
  }

  const lignes = t.split("\n").map((l) => l.trim());
  // Liste à puces : toutes les lignes commencent par « - » (ou « • »)
  if (lignes.every((l) => /^[-•]\s+\S/.test(l))) {
    return {
      type: "bulletList",
      content: lignes.map((l) => ({
        type: "listItem",
        content: [{ type: "paragraph", content: [{ type: "text", text: l.replace(/^[-•]\s+/, "").trim() }] }],
      })),
    };
  }
  if (lignes.every((l) => l.startsWith(">"))) {
    // Citation : lignes « > … » ; la dernière peut être « > — Nom, fonction »
    const contenuLignes = lignes.map((l) => l.replace(/^>\s?/, "").trim()).filter(Boolean);
    let auteur: string | undefined;
    let fonction: string | undefined;
    const derniere = contenuLignes[contenuLignes.length - 1] ?? "";
    const sig = reSignature.exec(derniere);
    if (sig && contenuLignes.length > 1) {
      contenuLignes.pop();
      const [nom, ...reste] = sig[1].split(",");
      auteur = nom.trim().slice(0, 160) || undefined;
      fonction = reste.join(",").trim().slice(0, 200) || undefined;
    }
    const texte = sansGuillemets(contenuLignes.join(" ").trim());
    if (!texte) return null;
    const attrs: Record<string, string> = {};
    if (auteur) attrs.auteur = auteur;
    if (fonction) attrs.fonction = fonction;
    return { type: "citation", attrs, content: [{ type: "text", text: texte }] };
  }
  return { type: "paragraph", content: [{ type: "text", text: t }] };
}

/**
 * Zone de texte de l'éditeur (+ photos supplémentaires) → contenu stocké.
 * Sans photo supplémentaire, le résultat est identique à l'ancien format
 * (aucun champ attrs) : rien ne change pour les articles simples.
 */
export function versDoc(texte: string, photos: PhotoArticle[] = [], meta: MetaArticle = {}): Record<string, unknown> {
  const content = texte
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map(noeudDe)
    .filter((n): n is Record<string, unknown> => n !== null);
  const doc: Record<string, unknown> = { type: "doc", content };
  const propres = photos
    .slice(0, PHOTOS_SUPPLEMENTAIRES_MAX)
    .map((p) => {
      const photo: Record<string, string> = { url: p.url.trim(), alt: p.alt.trim() };
      if (p.legende?.trim()) photo.legende = p.legende.trim();
      if (p.credit?.trim()) photo.credit = p.credit.trim();
      return photo;
    })
    .filter((p) => p.url);
  const attrs: Record<string, unknown> = {};
  if (propres.length) attrs.photos = propres;
  const nom = meta.signature?.nom.trim();
  if (nom) {
    attrs.signature = meta.signature?.fonction?.trim() ? { nom, fonction: meta.signature.fonction.trim() } : { nom };
  }
  if (meta.lieu?.trim()) attrs.lieu = meta.lieu.trim();
  // Sans photo, signature ni lieu : document identique à l'ancien format
  if (Object.keys(attrs).length) doc.attrs = attrs;
  return doc;
}

/** Contenu stocké → zone de texte de l'éditeur (réciproque de versDoc). */
export function versTexte(contenu: unknown): string {
  if (!estObjet(contenu) || !Array.isArray(contenu.content)) {
    // Formats tolérés en lecture (texte brut, blocs) : paragraphes seulement
    return lireCorps(contenu)
      .blocs.map((b) => (b.type === "paragraphe" || b.type === "citation" ? b.texte : ""))
      .filter(Boolean)
      .join("\n\n");
  }
  const parties: string[] = [];
  for (const n of contenu.content) {
    if (!estObjet(n)) continue;
    if (n.type === "paragraph") {
      // Texte saisi tel quel (sans retouche : un paragraphe « … » reste un paragraphe)
      const enfants = Array.isArray(n.content) ? n.content : [];
      const t = enfants.map((m) => (estObjet(m) ? texteDe(m.text) : "")).join("");
      if (t.trim()) parties.push(estEnExergue(n) ? `**${t.trim()}**` : t);
    } else if (n.type === "heading") {
      const t = texteDesEnfants(n);
      if (t) parties.push(`## ${t}`);
    } else if (n.type === "bulletList" || n.type === "orderedList") {
      const elements = elementsDeListe(n);
      if (elements.length) parties.push(elements.map((e) => `- ${e}`).join("\n"));
    } else if (n.type === "horizontalRule") {
      parties.push("---");
    } else if (n.type === "citation") {
      const t = texteDesEnfants(n);
      if (!t) continue;
      const attrs = estObjet(n.attrs) ? n.attrs : {};
      const sig = signatureCitation(facultatif(attrs.auteur, 160), facultatif(attrs.fonction, 200));
      parties.push([`> ${t}`, sig ? `> ${sig}` : ""].filter(Boolean).join("\n"));
    } else if (n.type === "photo" && estObjet(n.attrs)) {
      const numero = Number(n.attrs.numero);
      if (Number.isInteger(numero) && numero >= 2 && numero <= PHOTOS_MAX) parties.push(`[photo ${numero}]`);
    }
  }
  return parties.join("\n\n");
}

/** Bloc de citation prêt à insérer dans la zone de texte. */
export function texteCitation(texte: string, auteur?: string, fonction?: string): string {
  const sig = signatureCitation(auteur?.trim() || undefined, fonction?.trim() || undefined);
  return [`> ${sansGuillemets(texte.trim().replace(/\s*\n\s*/g, " "))}`, sig ? `> ${sig}` : ""].filter(Boolean).join("\n");
}

/** Échange les marqueurs [photo a] et [photo b] du texte (réorganisation). */
export function echangerMarqueurs(texte: string, a: number, b: number): string {
  return texte.replace(/\[photo\s+([2-4])\]/gi, (m, n) => {
    const k = Number(n);
    return k === a ? `[photo ${b}]` : k === b ? `[photo ${a}]` : m;
  });
}

/** Retire le marqueur de la photo `numero` et renumérote les suivantes. */
export function retirerMarqueur(texte: string, numero: number): string {
  return texte
    .replace(new RegExp(`\\n*\\[photo\\s+${numero}\\]\\n*`, "gi"), "\n\n")
    .replace(/\[photo\s+([2-4])\]/gi, (m, n) => (Number(n) > numero ? `[photo ${Number(n) - 1}]` : m))
    .replace(/^\n+|\n+$/g, "")
    .replace(/\n{3,}/g, "\n\n");
}

/**
 * Contrôle serveur des photos supplémentaires d'un contenu envoyé à l'API.
 * Renvoie un message d'erreur, ou null si tout est valide.
 */
export function erreurPhotosContenu(contenu: unknown): string | null {
  if (!estObjet(contenu) || contenu.attrs === undefined) return null;
  if (!estObjet(contenu.attrs)) return "contenu.attrs invalide";
  const { signature, lieu } = contenu.attrs;
  if (signature !== undefined) {
    if (!estObjet(signature)) return "signature invalide";
    const nom = texteDe(signature.nom).trim();
    if (nom.length < 2 || nom.length > SIGNATURE_NOM_MAX) return `signature : nom de 2 à ${SIGNATURE_NOM_MAX} caractères`;
    if (signature.fonction !== undefined && (typeof signature.fonction !== "string" || signature.fonction.length > SIGNATURE_FONCTION_MAX)) {
      return `signature : fonction de ${SIGNATURE_FONCTION_MAX} caractères au plus`;
    }
  }
  if (lieu !== undefined && (typeof lieu !== "string" || lieu.length > LIEU_MAX)) return `lieu : ${LIEU_MAX} caractères au plus`;
  const photos = contenu.attrs.photos;
  if (photos === undefined) return null;
  if (!Array.isArray(photos)) return "photos invalides";
  if (photos.length > PHOTOS_SUPPLEMENTAIRES_MAX) return `${PHOTOS_MAX} photos au maximum par article (photo à la une comprise)`;
  for (const [i, p] of photos.entries()) {
    const n = i + 2;
    if (!estObjet(p)) return `photo ${n} invalide`;
    const url = texteDe(p.url).trim();
    if (!url || url.length > 2048 || !imageAcceptee(url)) return `photo ${n} : adresse http(s) ou chemin du site attendu`;
    if (texteDe(p.alt).trim().length < 3) return `photo ${n} : texte alternatif obligatoire (3 caractères minimum)`;
    if (texteDe(p.legende).length > 500) return `photo ${n} : légende trop longue (500 caractères max)`;
    if (texteDe(p.credit).length > 200) return `photo ${n} : crédit trop long (200 caractères max)`;
  }
  return null;
}
