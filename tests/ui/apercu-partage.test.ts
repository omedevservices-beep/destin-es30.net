// =====================================================================
// Aperçu de partage (2026-12-25) — règles verrouillées :
//  - image JPEG 1200 × 630, moins de 290 Ko, quelle que soit la photo
//    (paysage, portrait, panorama, photo très détaillée et lourde) ;
//  - le serveur ne lit que les photos du site ou de son stockage Supabase
//    (aucun téléchargement d'adresse tierce, aucune sortie de public/) ;
//  - l'adresse de l'aperçu change quand la photo change (cache WhatsApp) ;
//  - les balises de partage sont produites par le serveur (generateMetadata).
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
  photoTraitable,
  slugApercuValide,
  versionPhoto,
} from "@/lib/server/apercu-partage";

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
  it("portrait 9:16 → photo entière sur fond flou, 1200 × 630", async () => {
    await verifier(await apercuDepuisOctets(await photo(720, 1280, "jpeg")));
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
    expect(src).toMatch(/openGraph: \{[\s\S]*?url,[\s\S]*?images: \[image\]/);
  });
});
