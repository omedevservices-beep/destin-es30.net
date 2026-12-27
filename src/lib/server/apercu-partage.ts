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
//   - photo verticale ou carrée (révisé le 2026-12-25, demande du fondateur :
//     la photo entière à 630 px de haut n'occupait qu'un tiers de la carte) :
//     on garde AU MOINS 65 % de sa hauteur, autour du sujet (zone d'intérêt
//     détectée par sharp, avec une marge au-dessus des têtes), et on l'agrandit
//     au maximum ; le fond flou ne couvre plus que l'éventuel reste. Mesuré sur
//     les photos réelles du site : groupe CANAD de 39 % à 61 % de la largeur
//     (personnes entières, pieds compris), portrait N&B de 58 % à 89 %,
//     portraits 9:16 de 30 % à 45 %, aucune tête coupée ;
//   - affiche, visuel ou document (texte, graphisme) : jamais recadré, montré
//     ENTIER sur un fond flou d'elle-même (un texte coupé serait illisible) ;
//   - panorama très large : photo entière sur fond flou.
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

// Le serveur en ligne a peu de mémoire : sharp n'y garde rien entre deux images
// et n'utilise qu'un fil (il redémarrait après une trentaine de fabrications).
sharp.cache(false);
sharp.concurrency(1);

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

/** Version de la composition : la changer change l'adresse de toutes les images
 *  d'aperçu, donc WhatsApp, Facebook et X redemandent la nouvelle image. */
export const VERSION_COMPOSITION = "2";

/** Empreinte courte de l'adresse de la photo et de la version de composition :
 *  change si la photo ou la composition change (cache WhatsApp, Facebook, X). */
export function versionPhoto(url: string): string {
  return createHash("sha256").update(`${VERSION_COMPOSITION}|${url}`).digest("hex").slice(0, 10);
}

/** Part minimale de la hauteur d'une photo verticale ou carrée gardée dans l'aperçu. */
export const PART_HAUTEUR_GARDEE = 0.65;
/** Position du centre du sujet dans la bande gardée (0 = haut, 1 = bas) : un peu
 *  sous le milieu, pour laisser de la marge au-dessus des têtes. */
export const POSITION_SUJET = 0.58;

/**
 * Proportions de la partie gardée d'une photo verticale ou carrée de
 * proportions `ratio` : la plus large possible (jusqu'au format de la carte,
 * 1,91:1) sans retirer plus de 35 % de sa hauteur.
 */
export function fenetrePartage(ratio: number): number {
  return Math.min(APERCU_LARGEUR / APERCU_HAUTEUR, ratio / PART_HAUTEUR_GARDEE);
}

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
 * doute, l'image est traitée en visuel, dont le traitement ne coupe jamais rien.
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

/** Visuel graphique (jamais recadré) d'après les mesures de mesurerImage. */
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
export async function lireSource(url: string): Promise<Buffer> {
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
  const cible = APERCU_LARGEUR / APERCU_HAUTEUR;

  // Paysage proche du format de la carte : remplissage, zone d'intérêt conservée
  // (règle déjà en ligne, inchangée ; la mesure « visuel » n'est pas fiable sur
  // les photos horizontales très détaillées : foules, marchandises).
  if (ratio >= 1.3 && ratio <= 2.4) {
    return sharp(source).rotate().resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "cover", position: sharp.strategy.attention });
  }

  // Verticale ou carrée : photo ou visuel (affiche, texte) ? Séparation nette
  // mesurée sur les images réelles du site pour ces formats.
  const visuel = ratio < 1.3 && estVisuel(await mesurerImage(source));

  // Photo verticale ou carrée : partie gardée autour du sujet, agrandie au maximum
  if (!visuel && ratio < 1.3) {
    const fenetre = fenetrePartage(ratio);
    if (fenetre >= cible * 0.99) {
      // La partie gardée a déjà le format de la carte : elle la remplit entièrement
      return sharp(source).rotate().resize(APERCU_LARGEUR, APERCU_HAUTEUR, { fit: "cover", position: sharp.strategy.attention });
    }
    const hauteurGardee = Math.round(largeur / fenetre);
    const haut = await hautDuSujet(source, largeur, hauteur, hauteurGardee);
    const largeurAffichee = Math.round(APERCU_HAUTEUR * fenetre);
    const premierPlan = await sharp(source)
      .rotate()
      .extract({ left: 0, top: haut, width: largeur, height: hauteurGardee })
      .resize(largeurAffichee, APERCU_HAUTEUR, { fit: "fill" })
      .toBuffer();
    return sharp(await fondFlou(source)).composite([{ input: premierPlan, gravity: "center" }]);
  }

  // Visuel (affiche, texte) ou panorama très large : image ENTIÈRE sur fond flou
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
export async function hautDuSujet(source: Buffer, largeur: number, hauteur: number, hauteurGardee: number): Promise<number> {
  // Analyse à la taille des photos du site (1600 px au plus) : sur une copie plus
  // petite, sharp place la zone d'intérêt différemment (têtes au ras du bord,
  // constaté sur les photos réelles)
  const echelle = Math.min(1, 1600 / largeur);
  const l = Math.max(1, Math.round(largeur * echelle));
  const hTotale = Math.max(1, Math.round(hauteur * echelle));
  const h = Math.max(1, Math.min(hTotale, Math.round(hauteurGardee * echelle)));
  // Photo déjà assez petite (cas courant) : lue directement, sans copie en mémoire.
  // Sinon deux étapes, sharp n'appliquant qu'un seul redimensionnement par chaîne.
  let photo = sharp(source).rotate();
  if (echelle < 1) {
    const { data, info } = await photo.resize(l, hTotale, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    photo = sharp(data, { raw: { width: l, height: hTotale, channels: info.channels } });
  }
  const { info } = await photo
    .resize(l, h, { fit: "cover", position: sharp.strategy.attention })
    .extractChannel(0) // seule la position trouvée compte, pas les pixels
    .raw()
    .toBuffer({ resolveWithObject: true });
  const offset = (info as { cropOffsetTop?: number }).cropOffsetTop;
  const centre = (offset === undefined ? (hTotale - h) / 2 : Math.abs(offset)) / echelle + hauteurGardee / 2;
  return Math.max(0, Math.min(hauteur - hauteurGardee, Math.round(centre - POSITION_SUJET * hauteurGardee)));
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
  return encoderJpeg(await composer(source));
}

/** JPEG de moins de 290 Ko : la qualité baisse par paliers si nécessaire. */
export async function encoderJpeg(image: ReturnType<typeof sharp>): Promise<Buffer> {
  // Pixels bruts : pas de réencodage intermédiaire (lent, avec perte en WebP).
  // JPEG standard : mozjpeg est environ 10 fois plus lent, or un robot d'aperçu attend peu.
  const { data, info } = await image.flatten({ background: "#011854" }).raw().toBuffer({ resolveWithObject: true });
  for (const qualite of [82, 74, 66, 58, 50, 40]) {
    const jpeg = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).jpeg({ quality: qualite }).toBuffer();
    if (jpeg.length <= APERCU_POIDS_MAX || qualite === 40) return jpeg;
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
