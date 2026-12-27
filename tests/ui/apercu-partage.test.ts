// =====================================================================
// Aperçu de partage (2026-12-25) — règles verrouillées :
//  - image JPEG 1200 × 630, moins de 290 Ko, quelle que soit la photo
//    (paysage, portrait, panorama, photo très détaillée et lourde) ;
//  - le serveur ne lit que les photos du site ou de son stockage Supabase
//    (aucun téléchargement d'adresse tierce, aucune sortie de public/) ;
//  - l'adresse de l'aperçu change quand la photo change (cache WhatsApp) ;
//  - les balises de partage sont produites par le serveur (generateMetadata).
// Révision du 2026-12-25 (photos trop petites dans la carte WhatsApp) :
//  - photo verticale ou carrée : au moins 65 % de sa hauteur gardée, agrandie
//    au maximum (bien plus large qu'une photo entière à 630 px de haut) ;
//  - affiche / texte : jamais recadrée, montrée entière ;
//  - la version de composition entre dans l'adresse (les robots redemandent).
// =====================================================================
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  APERCU_HAUTEUR,
  APERCU_LARGEUR,
  APERCU_POIDS_MAX,
  apercuDepuisOctets,
  fabriquerApercu,
  PART_HAUTEUR_GARDEE,
  estVisuel,
  fenetrePartage,
  mesurerImage,
  photoTraitable,
  slugApercuValide,
  versionPhoto,
} from "@/lib/server/apercu-partage";

/** « Photo » douce (dégradé + grain de capteur réaliste : une vraie photo n'a jamais
 *  d'aplat parfait), bords verts repérables à gauche et à droite. */
async function photoDouce(largeur: number, hauteur: number) {
  const brut = Buffer.alloc(largeur * hauteur * 3);
  for (let y = 0; y < hauteur; y++)
    for (let x = 0; x < largeur; x++) {
      const i = (y * largeur + x) * 3;
      const bord = x < 6 || x >= largeur - 6;
      const g = (Math.random() * 30) | 0;
      brut[i] = bord ? 0 : 90 + ((x * 80) / largeur) + g;
      brut[i + 1] = bord ? 255 : 70 + ((y * 90) / hauteur) + g;
      brut[i + 2] = bord ? 0 : 120 + g;
    }
  return sharp(brut, { raw: { width: largeur, height: hauteur, channels: 3 } }).jpeg({ quality: 92 }).toBuffer();
}

/** Affiche verticale : bandeau rouge en haut, bleu en bas, lignes de texte noires. */
async function affiche() {
  const lignes = Array.from({ length: 14 }, (_, i) => `<text x="50" y="${300 + i * 70}" font-size="40" font-family="Arial" fill="#111">Ligne de texte ${i + 1} à ne pas couper</text>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1528"><rect width="1080" height="1528" fill="#faf6eb"/><rect width="1080" height="160" fill="#ff0000"/><rect y="1368" width="1080" height="160" fill="#0000ff"/>${lignes}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

/** Colonnes (x) où la ligne du milieu de l'aperçu est franchement verte. */
async function colonnesVertes(jpeg: Buffer): Promise<number[]> {
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
  const y = Math.floor(info.height / 2);
  const xs: number[] = [];
  for (let x = 0; x < info.width; x++) {
    const i = (y * info.width + x) * info.channels;
    if (data[i + 1] > 180 && data[i] < 90 && data[i + 2] < 90) xs.push(x);
  }
  return xs;
}

/** Photo de test : bruit aléatoire (le pire cas pour la compression JPEG). */
async function photo(largeur: number, hauteur: number, format: "webp" | "png" | "jpeg" = "webp") {
  const brut = Buffer.alloc(largeur * hauteur * 3);
  for (let i = 0; i < brut.length; i++) brut[i] = (Math.random() * 255) | 0;
  return sharp(brut, { raw: { width: largeur, height: hauteur, channels: 3 } })[format]({ quality: 95 }).toBuffer();
}

async function verifier(tampon: Buffer) {
  const m = await sharp(tampon).metadata();
  expect(m.format).toBe("jpeg");
  expect([m.width, m.height]).toEqual([APERCU_LARGEUR, APERCU_HAUTEUR]);
  expect(tampon.length).toBeLessThanOrEqual(APERCU_POIDS_MAX);
}

describe("fabrication de l'image d'aperçu", () => {
  it("paysage 4:3 (cas courant), WebP lourd → JPEG 1200 × 630 < 290 Ko", async () => {
    await verifier(await apercuDepuisOctets(await photo(1600, 1200)));
  }, 30000);
  it("portrait 9:16 → JPEG 1200 × 630", async () => {
    await verifier(await apercuDepuisOctets(await photo(720, 1280, "jpeg")));
  }, 30000);
  it("photo verticale 3:4 : bien plus large qu'entière (au moins 65 % de la hauteur gardée)", async () => {
    const jpeg = await apercuDepuisOctets(await photoDouce(810, 1080));
    await verifier(jpeg);
    const xs = await colonnesVertes(jpeg);
    const largeur = xs[xs.length - 1] - xs[0];
    // Entière à 630 px de haut : 473 px. Attendu : 630 × 0,75 / 0,65 ≈ 727 px.
    expect(largeur).toBeGreaterThan(700);
    expect(largeur).toBeLessThan(760);
  }, 30000);
  it("affiche / texte verticale : jamais recadrée (haut rouge et bas bleu conservés)", async () => {
    const source = await affiche();
    expect(estVisuel(await mesurerImage(source))).toBe(true);
    const jpeg = await apercuDepuisOctets(source);
    await verifier(jpeg);
    const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => { const i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2]]; };
    const [r1, g1, b1] = px(600, 20);   // haut de l'affiche : rouge
    const [r2, g2, b2] = px(600, 610);  // bas de l'affiche : bleu
    expect(r1 > 180 && g1 < 80 && b1 < 80).toBe(true);
    expect(b2 > 180 && r2 < 80 && g2 < 80).toBe(true);
  }, 30000);
  it("panorama 4:1 et petite photo (agrandie sans déformation)", async () => {
    await verifier(await apercuDepuisOctets(await photo(2000, 500, "png")));
    await verifier(await apercuDepuisOctets(await photo(320, 240)));
  }, 30000);
  it("fichier qui n'est pas une image : erreur (la route renvoie alors vers la photo d'origine)", async () => {
    await expect(apercuDepuisOctets(Buffer.from("pas une image"))).rejects.toThrow();
  });
  it("lit une photo du site (public/) — bannière pour les articles sans photo", async () => {
    await verifier(await fabriquerApercu("/Assets/hero/nouveau/Bannière promotionnelle Destinées30.net.png"));
  }, 30000);
  it("refuse de sortir de public/", async () => {
    await expect(fabriquerApercu("/Assets/%2e%2e/%2e%2e/package.json")).rejects.toThrow();
  });
});

describe("sources autorisées (pas de téléchargement d'adresse tierce)", () => {
  const avant = process.env.NEXT_PUBLIC_SUPABASE_URL;
  afterEach(() => { process.env.NEXT_PUBLIC_SUPABASE_URL = avant; });
  it("stockage Supabase du site et fichiers du site : oui ; tout le reste : non", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://projet.supabase.co";
    expect(photoTraitable("https://projet.supabase.co/storage/v1/object/public/medias/a.webp")).toBe(true);
    expect(photoTraitable("/uploads/medias/a.webp")).toBe(true);
    expect(photoTraitable("/Assets/images/a.jpg")).toBe(true);
    expect(photoTraitable("https://autre.supabase.co/storage/v1/object/public/medias/a.webp")).toBe(false);
    expect(photoTraitable("http://projet.supabase.co/storage/v1/object/public/medias/a.webp")).toBe(false);
    expect(photoTraitable("https://projet.supabase.co/rest/v1/profiles")).toBe(false);
    expect(photoTraitable("http://169.254.169.254/latest/meta-data")).toBe(false);
    expect(photoTraitable("//autre.site/x.jpg")).toBe(false);
    expect(photoTraitable("/Assets/../.env")).toBe(false);
  });
});

describe("adresses d'articles", () => {
  it("accepte les anciennes adresses finissant par un tiret, refuse le reste", () => {
    expect(slugApercuValide("fictif-7-route-de-desserte-agricole-rehabilitee-donnees-de-")).toBe(true);
    expect(slugApercuValide("noel-2026-my2nm2wj-pbyy")).toBe(true);
    for (const mauvais of ["", "../etc", "A-majuscule", "a/b", "a.b", "x".repeat(201)]) expect(slugApercuValide(mauvais)).toBe(false);
  });
});

describe("règle de cadrage du partage", () => {
  it("partie gardée : la plus large possible, jamais moins de 65 % de la hauteur", () => {
    expect(PART_HAUTEUR_GARDEE).toBe(0.65);
    expect(fenetrePartage(0.75)).toBeCloseTo(0.75 / 0.65, 5);   // groupe vertical
    expect(fenetrePartage(9 / 16)).toBeCloseTo(9 / 16 / 0.65, 5);
    expect(fenetrePartage(1.25)).toBeCloseTo(1200 / 630, 5);      // presque carré : carte pleine
    for (const r of [0.5, 0.6, 0.75, 0.9, 1, 1.1]) expect(r / fenetrePartage(r)).toBeGreaterThanOrEqual(0.65 - 1e-9);
  });
  it("une photo douce n'est pas prise pour un visuel", async () => {
    expect(estVisuel(await mesurerImage(await photoDouce(810, 1080)))).toBe(false);
  }, 30000);
  it("un document au texte très clairsemé (grands fonds unis) est un visuel", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1528"><rect width="1080" height="1528" fill="#fff"/><text x="80" y="200" font-size="60" font-family="Georgia" fill="#333">Communiqué</text><text x="80" y="1400" font-size="30" font-family="Georgia" fill="#555">Signature</text></svg>`;
    expect(estVisuel(await mesurerImage(await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer()))).toBe(true);
  }, 30000);
});

describe("balises de partage", () => {
  it("l'adresse de l'aperçu change quand la photo change", () => {
    expect(versionPhoto("/a.webp")).toBe(versionPhoto("/a.webp"));
    expect(versionPhoto("/a.webp")).not.toBe(versionPhoto("/b.webp"));
  });
  it("generateMetadata : aperçu JPEG déclaré, url, site, carte X grand format", () => {
    const src = readFileSync(path.resolve(__dirname, "../../src/app/article/[slug]/page.tsx"), "utf8");
    expect(src).toMatch(/url: `\/apercu\/\$\{a\.slug\}\.jpg\?v=\$\{versionPhoto\(a\.image \|\| "banniere"\)\}`/);
    expect(src).toMatch(/type: "image\/jpeg"/);
    expect(src).toMatch(/siteName: "DESTINÉES30\.NET"/);
    expect(src).toMatch(/card: "summary_large_image"/);
    expect(src).toMatch(/openGraph: \{[\s\S]*?url,[\s\S]*?images: \[robotHorizontal\(agent\) \? image : carte\]/);
  });
});
