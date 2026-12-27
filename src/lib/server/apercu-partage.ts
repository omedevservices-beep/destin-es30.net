// =====================================================================
// Image d'aperçu de partage (WhatsApp, Facebook, X, LinkedIn…).
//
// Cause du problème corrigé (2026-12-25) : les photos des articles sont
// stockées en WebP, parfois au-delà de 300 Ko, parfois en portrait, et
// leurs dimensions n'étaient pas déclarées. WhatsApp ignore alors l'image
// et n'affiche que l'adresse. Les photos d'origine ne sont pas modifiées :
// on fabrique à la demande une COPIE dédiée au partage, à partir de la
// vraie photo à la une de l'article :
//   - JPEG (lu par tous les robots d'aperçu), 1200 × 900 (format 4:3, celui de
//     presque toutes les photos du site ; révisé le 2026-12-27, demande du
//     fondateur : l'image doit remplir la carte WhatsApp, sans bandes floues) ;
//   - moins de 300 Ko (limite pratique de WhatsApp) ;
//   - photo 4:3 : montrée entière ; autre photo paysage : cadrage intelligent
//     (zone d'intérêt conservée) ;
//   - photo verticale ou carrée : toute la largeur, bande 4:3 autour du sujet
//     (zone d'intérêt détectée par sharp, avec une marge au-dessus des têtes) ;
//   - affiche ou document vertical : toute la largeur, à partir du HAUT (logo et
//     titre lisibles) ; le visuel complet reste visible dans l'article ;
//   - panorama ou bannière très large : image entière sur fond flou.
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
export const APERCU_HAUTEUR = 900;
/** Au-delà de ces proportions (bannière, panorama), l'image n'est plus recadrée. */
const RATIO_MAX_REMPLI = 2;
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

/** Version de la composition : la changer change l'adresse de toutes les images
 *  d'aperçu, donc WhatsApp, Facebook et X redemandent la nouvelle image. */
export const VERSION_COMPOSITION = "3";

/** Empreinte courte de l'adresse de la photo et de la version de composition :
 *  change si la photo ou la composition change (cache WhatsApp, Facebook, X). */
export function versionPhoto(url: string): string {
  return createHash("sha256").update(`${VERSION_COMPOSITION}|${url}`).digest("hex").slice(0, 10);
}

/** Position du centre du sujet dans la bande gardée (0 = haut, 1 = bas) : un peu
 *  sous le milieu, pour laisser de la marge au-dessus des têtes. */
export const POSITION_SUJET = 0.58;

/** Seuils de la détection « visuel » (affiche, document, logo) — voir mesurerImage. */
export const SEUIL_BORDS_NETS = 0.035;
export const SEUIL_APLATS = 0.75;

/**
 * Mesures qui distinguent un visuel graphique (affiche, carton de vœux,
 * document, logo) d'une photographie, sur une copie de 512 px :
 *  - bordsNets : part des pixels dont l'écart avec le voisin de droite ou du
 *    dessous dépasse 80 niveaux (lettres, contours) ;
 *  - aplats : part des pixels identiques (±2) à ces voisins (fonds unis d'un
 *    document au texte clairsemé).
 * Étalonnage (images réelles du site et affiches de test, formats verticaux et
 * carrés) : photos ≤ 0,016 de bords nets et ≤ 0,65 d'aplats ; visuels ≥ 0,052
 * de bords nets ou ≥ 0,80 d'aplats. Les seuils sont au milieu : en cas de
 * doute, l'image est traitée en visuel : cadrée à partir du haut.
 * Utilisée seulement pour les formats verticaux et carrés : sur les photos
 * horizontales très détaillées (foules), la mesure se confond avec un visuel.
 */
export async function mesurerImage(source: Buffer): Promise<{ bordsNets: number; aplats: number }> {
  const { data, info } = await sharp(source, { failOn: "error", limitInputPixels: 60_000_000 })
    .rotate()
    .resize(512, 512, { fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const L = info.width;
  const H = info.height;
  let nets = 0;
  let plats = 0;
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < L - 1; x++) {
      const i = (y * L + x) * 3;
      const d = i + 3;
      const b = i + L * 3;
      let ecart = 0;
      for (let k = 0; k < 3; k++) ecart = Math.max(ecart, Math.abs(data[i + k] - data[d + k]), Math.abs(data[i + k] - data[b + k]));
      if (ecart >= 80) nets++;
      if (ecart <= 2) plats++;
    }
  }
  return { bordsNets: nets / (L * H), aplats: plats / (L * H) };
}

/** Visuel graphique (cadré à partir du haut) d'après les mesures de mesurerImage. */
export const estVisuel = (m: { bordsNets: number; aplats: number }) => m.bordsNets >= SEUIL_BORDS_NETS || m.aplats >= SEUIL_APLATS;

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

/** Compose l'image 1200 × 900 à partir de la photo (sans la déformer). */
async function composer(source: Buffer): Promise<ReturnType<typeof sharp>> {
  const base = sharp(source, { failOn: "error", limitInputPixels: 60_000_000 }).rotate();
  const meta = await base.metadata();
  const largeur = meta.autoOrient?.width ?? meta.width ?? 0;
  const hauteur = meta.autoOrient?.height ?? meta.height ?? 0;
  if (!largeur || !hauteur) throw new Error("photo illisible");
  const ratio = largeur / hauteur;

  // Paysage : remplissage de la carte, zone d'intérêt conservée (une photo 4:3
  // est montrée entière)
  if (ratio >= 1.3 && ratio <= RATIO_MAX_REMPLI) {
    return sharp(source).rotate().resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "cover", position: sharp.strategy.attention });
  }

  // Verticale ou carrée : toute la largeur, sans bandes sur les côtés. Affiche ou
  // document : à partir du haut (logo, titre) ; photo : autour du sujet.
  if (ratio < 1.3) {
    const hauteurGardee = Math.min(hauteur, Math.max(1, Math.round((largeur * APERCU_HAUTEUR) / APERCU_LARGEUR)));
    const haut = estVisuel(await mesurerImage(source)) ? 0 : await hautDuSujet(source, largeur, hauteur, hauteurGardee);
    return sharp(source)
      .rotate()
      .extract({ left: 0, top: haut, width: largeur, height: hauteurGardee })
      .resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "fill" });
  }

  // Panorama ou bannière très large : image ENTIÈRE sur fond flou
  const premierPlan = await sharp(source)
    .rotate()
    .resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "inside", withoutEnlargement: false })
    .toBuffer();
  return sharp(await fondFlou(source)).composite([{ input: premierPlan, gravity: "center" }]);
}

/** Fond de la carte : la photo elle-même, floutée et assombrie. */
function fondFlou(source: Buffer): Promise<Buffer> {
  return sharp(source)
    .rotate()
    .resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "cover" })
    .blur(28)
    .modulate({ brightness: 0.55 })
    .toBuffer();
}

/**
 * Position verticale (pixels, photo d'origine) de la bande gardée de hauteur
 * `hauteurGardee`. sharp repère la zone d'intérêt (peau, couleurs, contrastes)
 * (copie de 1600 px de large au plus) ; son centre est placé à POSITION_SUJET de la bande
 * (un peu sous le milieu) : la zone d'intérêt tombe souvent sur les corps ou
 * les mains, et les têtes, au-dessus, restaient sinon au ras du bord.
 */
async function hautDuSujet(source: Buffer, largeur: number, hauteur: number, hauteurGardee: number): Promise<number> {
  // Analyse à la taille des photos du site (1600 px au plus) : sur une copie plus
  // petite, sharp place la zone d'intérêt différemment (têtes au ras du bord,
  // constaté sur les photos réelles)
  const echelle = Math.min(1, 1600 / largeur);
  const l = Math.max(1, Math.round(largeur * echelle));
  const hTotale = Math.max(1, Math.round(hauteur * echelle));
  const h = Math.max(1, Math.min(hTotale, Math.round(hauteurGardee * echelle)));
  // Deux étapes : sharp n'applique qu'un seul redimensionnement par chaîne
  const reduite = await sharp(source).rotate().resize(l, hTotale, { fit: "fill" }).toBuffer();
  const { info } = await sharp(reduite)
    .resize(l, h, { fit: "cover", position: sharp.strategy.attention })
    .toBuffer({ resolveWithObject: true });
  const offset = (info as { cropOffsetTop?: number }).cropOffsetTop;
  const centre = (offset === undefined ? (hTotale - h) / 2 : Math.abs(offset)) / echelle + hauteurGardee / 2;
  return Math.max(0, Math.min(hauteur - hauteurGardee, Math.round(centre - POSITION_SUJET * hauteurGardee)));
}

/**
 * Fabrique l'image d'aperçu (JPEG 1200 × 900, < 290 Ko) de la photo donnée.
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
