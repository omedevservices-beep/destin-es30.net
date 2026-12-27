// =====================================================================
// Carte de partage VERTICALE d'un article : JPEG 1200 × 1500 (4:5).
//
//   ┌──────────────┐
//   │    photo     │  pleine largeur, 900 à 1000 px de haut
//   ├──────────────┤  filet jaune
//   │ logo   RUBR. │
//   │ TITRE        │
//   │ description  │
//   │ date    site │
//   └──────────────┘
//
// Cadrage de la photo (ni flou, ni bande, ni déformation) :
//  - photo 4:3 (presque toutes celles du site, affiches comprises) : ENTIÈRE ;
//  - plus large : hauteur 900, côtés recadrés autour de la zone d'intérêt ;
//  - verticale ou carrée : hauteur 1000, bande choisie autour du sujet ;
//  - affiche ou document vertical : à partir du haut (logo et titre lisibles).
// Sans photo exploitable, un panneau aux couleurs du média la remplace.
//
// Le bloc de texte est dessiné par next/og (fourni avec Next.js) avec les
// polices du dépôt : le rendu ne dépend pas des polices du serveur.
// =====================================================================
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import sharp, { type OutputInfo } from "sharp";
import type { Article } from "../types";
import { formatDateLongue } from "../utils";
import { encoderJpeg, estVisuel, fabriquerApercu, hautDuSujet, lireSource, mesurerImage, photoTraitable, versionPhoto } from "./apercu-partage";
import { stoquerFichier, urlMedia } from "./storage";

export const CARTE_LARGEUR = 1200;
export const CARTE_HAUTEUR = 1500;
export const PHOTO_HAUTEUR_MIN = 900;
export const PHOTO_HAUTEUR_MAX = 1000;

/** À changer quand la composition change : toutes les adresses changent, les
 *  plateformes redemandent donc l'image. */
const VERSION_CARTE = "1";

export type ContenuCarte = Pick<Article, "titre" | "chapeau" | "badge" | "publie_le" | "image">;

/** Empreinte de tout ce qui est visible sur la carte. */
export function versionCarte(a: ContenuCarte): string {
  return createHash("sha256")
    .update(JSON.stringify([VERSION_CARTE, domaine() ?? "", a.image ?? "", a.titre, a.chapeau, a.badge ?? "", a.publie_le]))
    .digest("hex")
    .slice(0, 10);
}

/**
 * Texte dessinable avec nos polices : lettres « stylées » Unicode ramenées à
 * l'alphabet normal, émojis et autres signes absents des polices retirés
 * (next/og irait sinon les chercher sur un serveur tiers).
 */
export function texteCarte(texte: string): string {
  return texte
    .normalize("NFKC")
    .replace(/[^\u0020-\u007E\u00A0-\u017F\u2013\u2014\u2018-\u201E\u2022\u2026\u2039\u203A\u20AC\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Hauteur de la photo sur la carte, selon ses proportions (largeur / hauteur). */
export function hauteurPhoto(ratio: number): number {
  return Math.round(Math.min(PHOTO_HAUTEUR_MAX, Math.max(PHOTO_HAUTEUR_MIN, CARTE_LARGEUR / ratio)));
}

/** Encombrement d'un texte : une capitale est plus large qu'une minuscule. */
const encombrement = (t: string) => t.length + (t.match(/\p{Lu}/gu)?.length ?? 0) * 0.3;

/** Coupe entre deux mots pour tenir dans `max` (en encombrement) : jamais de mot tronqué. */
export function limiter(texte: string, max: number): string {
  if (encombrement(texte) <= max) return texte;
  const mots = texte.split(" ");
  while (mots.length > 1 && encombrement(mots.join(" ")) > max - 1) mots.pop();
  return mots.join(" ").replace(/[\s,;:.«–—-]+$/, "") + "…";
}

/** Marge ajoutée au-dessus du sujet d'une photo verticale (part de la hauteur gardée). */
const MARGE_TETE = 0.05;

type Pixels = { data: Buffer; info: OutputInfo };

/** Photo cadrée à la largeur de la carte (pixels bruts), à la hauteur voulue ou selon ses proportions. */
async function cadrerPhoto(source: Buffer, hauteurVoulue?: number): Promise<Pixels> {
  const meta = await sharp(source, { failOn: "error", limitInputPixels: 60_000_000 }).metadata();
  const largeur = meta.autoOrient?.width ?? meta.width ?? 0;
  const hauteur = meta.autoOrient?.height ?? meta.height ?? 0;
  if (!largeur || !hauteur) throw new Error("photo illisible");
  const zone = hauteurVoulue ?? hauteurPhoto(largeur / hauteur);
  let image = sharp(source).rotate();
  const gardee = Math.max(1, Math.round((largeur * zone) / CARTE_LARGEUR));
  if (gardee < hauteur) {
    const haut = estVisuel(await mesurerImage(source)) ? 0 : Math.max(0, (await hautDuSujet(source, largeur, hauteur, gardee)) - Math.round(MARGE_TETE * gardee));
    image = image.extract({ left: 0, top: haut, width: largeur, height: gardee });
  }
  return image
    .resize(CARTE_LARGEUR, zone, { fit: "cover", position: sharp.strategy.attention })
    .flatten({ background: "#ffffff" })
    .raw()
    .toBuffer({ resolveWithObject: true });
}

let polices: Promise<{ name: string; data: Buffer; weight: 400 | 500 | 700; style: "normal" }[]> | undefined;
function chargerPolices() {
  const lire = (fichier: string) => fs.readFile(path.join(process.cwd(), "src", "assets", "polices", fichier));
  polices ??= Promise.all([lire("Poppins-Medium.ttf"), lire("Poppins-Bold.ttf"), lire("ArchivoBlack-Regular.ttf")]).then(
    ([moyen, gras, logo]) => [
      { name: "Poppins", data: moyen, weight: 500, style: "normal" },
      { name: "Poppins", data: gras, weight: 700, style: "normal" },
      { name: "Archivo Black", data: logo, weight: 400, style: "normal" },
    ],
  );
  return polices;
}

function Logo({ taille, clair }: { taille: number; clair?: boolean }) {
  return (
    <div style={{ display: "flex", fontFamily: "Archivo Black", fontSize: taille, lineHeight: 1 }}>
      <span style={{ color: clair ? "#ffffff" : "#0151d2" }}>DESTINÉES30</span>
      <span style={{ color: clair ? "#f6cb09" : "#cb0205" }}>.NET</span>
    </div>
  );
}

/** Domaine public du site, affiché en bas de la carte (null en développement). */
function domaine(): string | null {
  try {
    const hote = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").hostname;
    if (hote.includes(".") && !/^[\d.]+$/.test(hote)) return hote.replace(/^www\./, "");
  } catch {
    // variable absente ou invalide
  }
  return null;
}

/** Bloc éditorial (et panneau du média quand il n'y a pas de photo), en PNG. */
async function dessinerTexte(a: ContenuCarte, hauteur: number, panneau: number): Promise<Buffer> {
  const titre = limiter(texteCarte(a.titre), 160);
  const place = encombrement(titre);
  const taille = place <= 70 ? 62 : place <= 95 ? 52 : 44;
  const lignes = place <= 95 ? 3 : 4;
  const lignesDescription = hauteur - panneau >= 560 ? 3 : 2;
  const reponse = new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#ffffff", fontFamily: "Poppins" }}>
        {panneau > 0 && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: panneau, background: "#011854" }}>
            <Logo taille={96} clair />
            <div style={{ display: "flex", marginTop: 34, fontSize: 34, fontWeight: 500, letterSpacing: 10, color: "#c9d6ee" }}>PRESSE ÉCRITE EN LIGNE</div>
          </div>
        )}
        <div style={{ display: "flex", height: 10, background: "#f6cb09" }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flexGrow: 1, padding: "30px 56px 32px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <Logo taille={38} />
            <div style={{ display: "flex", background: "#cb0205", color: "#ffffff", fontSize: 25, fontWeight: 700, letterSpacing: 1, padding: "7px 20px", borderRadius: 4 }}>
              {limiter(texteCarte(a.badge || "Article"), 28).toUpperCase()}
            </div>
          </div>
          <div style={{ display: "block", lineClamp: lignes, color: "#011854", fontSize: taille, fontWeight: 700, lineHeight: 1.17, letterSpacing: -0.5 }}>{titre}</div>
          <div style={{ display: "block", lineClamp: lignesDescription, color: "#5b6475", fontSize: 29, fontWeight: 500, lineHeight: 1.36 }}>
            {limiter(texteCarte(a.chapeau), lignesDescription * 64)}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", borderTop: "2px solid #dbe2ee", paddingTop: 18, fontSize: 26, fontWeight: 500, color: "#1a1f2e" }}>
            <span>{formatDateLongue(a.publie_le)}</span>
            <span style={{ color: "#0151d2", fontWeight: 700 }}>{domaine() ?? "Presse écrite en ligne"}</span>
          </div>
        </div>
      </div>
    ),
    { width: CARTE_LARGEUR, height: hauteur, fonts: await chargerPolices() },
  );
  return Buffer.from(await reponse.arrayBuffer());
}

/** Compose la carte à partir des octets de la photo (null : pas de photo). */
export async function composerCarte(a: ContenuCarte, source: Buffer | null): Promise<Buffer> {
  if (!source) return encoderJpeg(sharp(await dessinerTexte(a, CARTE_HAUTEUR, PHOTO_HAUTEUR_MIN)));
  const photo = await cadrerPhoto(source);
  const texte = await dessinerTexte(a, CARTE_HAUTEUR - photo.info.height, 0);
  const { width, height, channels } = photo.info;
  return encoderJpeg(
    sharp({ create: { width: CARTE_LARGEUR, height: CARTE_HAUTEUR, channels: 3, background: "#ffffff" } }).composite([
      { input: photo.data, raw: { width, height, channels }, left: 0, top: 0 },
      { input: texte, left: 0, top: height },
    ]),
  );
}

/** Carte prête à servir ; `complete` est faux si la photo prévue n'a pas pu être lue. */
export type Carte = { jpeg: Buffer; complete: boolean };

async function fabriquerCarte(a: ContenuCarte): Promise<Carte> {
  if (!a.image) return { jpeg: await composerCarte(a, null), complete: true };
  try {
    if (!photoTraitable(a.image)) throw new Error("photo hébergée hors du site");
    return { jpeg: await composerCarte(a, await lireSource(a.image)), complete: true };
  } catch (erreur) {
    console.warn("[partage] carte sans photo :", erreur instanceof Error ? erreur.message : erreur);
    return { jpeg: await composerCarte(a, null), complete: false };
  }
}

/**
 * Copie durable de la carte dans le stockage du site (« partage/… ») : elle
 * n'est fabriquée qu'une fois, même si le serveur redémarre. Le nom contient la
 * version : une carte modifiée est un nouveau fichier. En production seulement ;
 * toute erreur est sans effet (la carte est alors refabriquée).
 */
const cheminCarte = (cle: string) => `partage/${cle}.jpg`;
const stockageActif = () => !process.env.VITEST && domaine() !== null && urlMedia("x").startsWith("https://");

async function lireCarteEnregistree(cle: string): Promise<Buffer | null> {
  if (!stockageActif()) return null;
  try {
    const reponse = await fetch(urlMedia(cheminCarte(cle)), { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000) });
    if (!reponse.ok || reponse.headers.get("content-type") !== "image/jpeg") return null;
    return Buffer.from(await reponse.arrayBuffer());
  } catch {
    return null;
  }
}

function enregistrerCarte(cle: string, jpeg: Buffer): void {
  if (!stockageActif()) return;
  stoquerFichier(cheminCarte(cle), jpeg, "image/jpeg").catch((erreur: unknown) => {
    console.warn("[partage] carte non enregistrée :", erreur instanceof Error ? erreur.message : erreur);
  });
}

async function obtenirCarte(cle: string, fabriquer: () => Promise<Carte>): Promise<Carte> {
  const enregistree = await lireCarteEnregistree(cle);
  if (enregistree) return { jpeg: enregistree, complete: true };
  // Une seule fabrication à la fois : le petit serveur en ligne manque sinon de
  // mémoire et de processeur quand plusieurs articles sont demandés ensemble.
  const calcul = file.then(fabriquer);
  file = calcul.catch(() => {});
  const carte = await calcul;
  if (carte.complete) enregistrerCarte(cle, carte.jpeg);
  return carte;
}
let file: Promise<unknown> = Promise.resolve();

// Cache mémoire (40 cartes, ~10 Mo). La promesse est gardée : des demandes
// simultanées partagent un seul calcul. Un résultat incomplet n'est pas retenu.
const cache = new Map<string, Promise<Carte>>();
export const carteEnCache = (slug: string, a: ContenuCarte) => enCache(`${slug}-${versionCarte(a)}`, () => fabriquerCarte(a));

function enCache(cle: string, fabriquer: () => Promise<Carte>): Promise<Carte> {
  const present = cache.get(cle);
  if (present) return present;
  const calcul = obtenirCarte(cle, fabriquer);
  cache.set(cle, calcul);
  calcul.then((c) => { if (!c.complete) cache.delete(cle); }, () => cache.delete(cle));
  if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  return calcul;
}

/** Image horizontale 1200 × 630 de la photo : même enregistrement durable, même file. */
export async function horizontaleEnCache(slug: string, photo: string): Promise<Buffer> {
  const { jpeg } = await enCache(`${slug}-h-${versionPhoto(photo)}`, async () => ({ jpeg: await fabriquerApercu(photo), complete: true }));
  return jpeg;
}

/** Photo de partage 4:3, donnée à WhatsApp pour l'aperçu d'un lien. */
export const PHOTO_LARGEUR = 1200;
export const PHOTO_HAUTEUR = 900;
/** À changer quand le cadrage 4:3 change (nouvelle adresse, nouvel aperçu). */
const VERSION_PHOTO = "1";
export const versionPhotoPartage = (photo: string) => versionPhoto(`4x3-${VERSION_PHOTO}|${photo}`);

/** Photo seule en 4:3 : pleine image, sans texte, ni flou, ni bande. */
export async function photoDepuisOctets(source: Buffer): Promise<Buffer> {
  const { data, info } = await cadrerPhoto(source, PHOTO_HAUTEUR);
  return encoderJpeg(sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }));
}

export async function photoEnCache(slug: string, photo: string): Promise<Buffer> {
  const { jpeg } = await enCache(`${slug}-p-${versionPhotoPartage(photo)}`, async () => ({ jpeg: await photoDepuisOctets(await lireSource(photo)), complete: true }));
  return jpeg;
}

/**
 * Image donnée pour l'aperçu d'un LIEN (l'application écrit elle-même le titre
 * et l'extrait dessous) :
 *  - Facebook, Messenger, LinkedIn : cadre horizontal, version 1200 × 630 ;
 *  - WhatsApp, Telegram et les autres : photo 4:3, comme les liens de presse que
 *    WhatsApp affiche en grand. Une image verticale y devient une vignette.
 */
export const robotHorizontal = (agent: string) => /facebookexternalhit|facebot|meta-externalagent|linkedinbot|twitterbot\/|^twitterbot/i.test(agent);
/** Robots d'aperçu : ils demandent l'image juste après la page. */
export const robotApercu = (agent: string) => robotHorizontal(agent) || /whatsapp|telegrambot|skypeuripreview|slackbot|discordbot/i.test(agent);
