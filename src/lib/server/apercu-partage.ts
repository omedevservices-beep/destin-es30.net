// =====================================================================
// Image d'aperçu de partage (WhatsApp, Facebook, X, LinkedIn…).
//
// Cause du problème corrigé (2026-12-25) : les photos des articles sont
// stockées en WebP, parfois au-delà de 300 Ko, parfois en portrait, et
// leurs dimensions n'étaient pas déclarées. WhatsApp ignore alors l'image
// et n'affiche que l'adresse. Les photos d'origine ne sont pas modifiées :
// on fabrique à la demande une COPIE dédiée au partage, à partir de la
// vraie photo à la une de l'article :
//   - JPEG (lu par tous les robots d'aperçu), 1200 × 630 (format 1,91:1
//     recommandé par Facebook/WhatsApp et X « summary_large_image ») ;
//   - moins de 300 Ko (limite pratique de WhatsApp) ;
//   - photo paysage : cadrage intelligent (zone d'intérêt conservée) ;
//   - photo portrait ou très large : photo ENTIÈRE, posée sur un fond flou
//     d'elle-même (rien n'est coupé, rien n'est déformé).
//
// Sécurité : la photo n'est lue que sur le disque du site (public/, médias
// locaux) ou téléchargée depuis le stockage Supabase du site. Aucune autre
// adresse n'est téléchargée par le serveur (pas de SSRF) : pour une photo
// hébergée ailleurs, le partage utilise directement son adresse d'origine.
// =====================================================================
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { fichierMediaLocal } from "./storage";

export const APERCU_LARGEUR = 1200;
export const APERCU_HAUTEUR = 630;
/** Poids maximal visé : WhatsApp ignore les images d'aperçu plus lourdes. */
export const APERCU_POIDS_MAX = 290 * 1024;
/** Taille maximale de la photo source téléchargée (protection mémoire). */
const SOURCE_POIDS_MAX = 15 * 1024 * 1024;

/**
 * Adresse d'article acceptée par /apercu/<slug>.jpg : même règle que la base
 * (CHECK slug ~ '^[a-z0-9-]+$'), longueur bornée. Les anciens articles dont
 * l'adresse finit par un tiret (« …-donnees-de- ») sont donc acceptés.
 */
export const slugApercuValide = (slug: string) => /^[a-z0-9-]{1,200}$/.test(slug);

/** Empreinte courte de l'adresse de la photo : change si la photo change (cache WhatsApp). */
export function versionPhoto(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 10);
}

/** Hôte du stockage Supabase du site (seule source distante autorisée). */
function hoteStockage(): string | null {
  try {
    return process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host : null;
  } catch {
    return null;
  }
}

/**
 * Vrai si le serveur peut fabriquer l'aperçu de cette photo (photo du site ou
 * de son stockage). Sinon, le partage utilise l'adresse d'origine telle quelle.
 */
export function photoTraitable(url: string): boolean {
  if (url.startsWith("/") && !url.startsWith("//")) return !url.includes("..");
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.host === hoteStockage() && u.pathname.startsWith("/storage/v1/object/public/");
  } catch {
    return false;
  }
}

/** Lit les octets de la photo source (disque ou stockage du site). */
async function lireSource(url: string): Promise<Buffer> {
  if (url.startsWith("/")) {
    const media = fichierMediaLocal(url);
    if (media) return fs.readFile(media);
    // Fichier statique du site (« /Assets/… ») : jamais en dehors de public/
    const racine = path.resolve(process.cwd(), "public");
    const cible = path.resolve(racine, "." + decodeURIComponent(url.split(/[?#]/)[0]));
    if (!cible.startsWith(racine + path.sep)) throw new Error("chemin refusé");
    return fs.readFile(cible);
  }
  const reponse = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!reponse.ok) throw new Error(`photo source indisponible (${reponse.status})`);
  const annonce = Number(reponse.headers.get("content-length") || 0);
  if (annonce > SOURCE_POIDS_MAX) throw new Error("photo source trop lourde");
  const tampon = Buffer.from(await reponse.arrayBuffer());
  if (tampon.length > SOURCE_POIDS_MAX) throw new Error("photo source trop lourde");
  return tampon;
}

/** Compose l'image 1200 × 630 à partir de la photo (sans la déformer). */
async function composer(source: Buffer): Promise<ReturnType<typeof sharp>> {
  const base = sharp(source, { failOn: "error", limitInputPixels: 60_000_000 }).rotate();
  const meta = await base.metadata();
  const largeur = meta.autoOrient?.width ?? meta.width ?? 0;
  const hauteur = meta.autoOrient?.height ?? meta.height ?? 0;
  if (!largeur || !hauteur) throw new Error("photo illisible");
  const ratio = largeur / hauteur;

  // Paysage proche du format cible : on remplit le cadre, zone d'intérêt conservée
  if (ratio >= 1.3 && ratio <= 2.4) {
    return sharp(source).rotate().resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "cover", position: sharp.strategy.attention });
  }

  // Portrait, carré ou panorama : photo entière sur fond flou d'elle-même
  const fond = await sharp(source)
    .rotate()
    .resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "cover" })
    .blur(28)
    .modulate({ brightness: 0.55 })
    .toBuffer();
  const premierPlan = await sharp(source)
    .rotate()
    .resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "inside", withoutEnlargement: false })
    .toBuffer();
  return sharp(fond).composite([{ input: premierPlan, gravity: "center" }]);
}

/**
 * Fabrique l'image d'aperçu (JPEG 1200 × 630, < 290 Ko) de la photo donnée.
 * La qualité baisse par paliers seulement si le poids dépasse la limite.
 */
export async function fabriquerApercu(url: string): Promise<Buffer> {
  return apercuDepuisOctets(await lireSource(url));
}

/** Même traitement, à partir des octets de la photo (utilisé aussi par les tests). */
export async function apercuDepuisOctets(source: Buffer): Promise<Buffer> {
  const image = await composer(source);
  const pixels = await image.flatten({ background: "#011854" }).toBuffer();
  for (const qualite of [84, 76, 68, 60, 52]) {
    const jpeg = await sharp(pixels).jpeg({ quality: qualite, mozjpeg: true, progressive: true }).toBuffer();
    if (jpeg.length <= APERCU_POIDS_MAX || qualite === 52) return jpeg;
  }
  throw new Error("inaccessible");
}

// ---------------------------------------------------------------------
// Petit cache mémoire : les robots d'aperçu redemandent souvent la même
// image (plusieurs partages d'affilée). 40 aperçus au plus (~6 Mo).
// ---------------------------------------------------------------------
const cache = new Map<string, Buffer>();
export async function apercuEnCache(url: string): Promise<Buffer> {
  const present = cache.get(url);
  if (present) return present;
  const jpeg = await fabriquerApercu(url);
  cache.set(url, jpeg);
  if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  return jpeg;
}
