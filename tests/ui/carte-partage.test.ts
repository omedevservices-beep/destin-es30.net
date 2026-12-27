// =====================================================================
// Carte de partage verticale (2026-12-27) — règles verrouillées :
//  - JPEG 1200 × 1500, moins de 290 Ko, avec ou sans photo ;
//  - photo 4:3 entière, jamais déformée ni entourée de bandes ;
//  - l'adresse change dès qu'un élément visible change ;
//  - og:image verticale, sauf robots qui recadrent à l'horizontale.
// =====================================================================
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { APERCU_POIDS_MAX } from "@/lib/server/apercu-partage";
import {
  CARTE_HAUTEUR,
  CARTE_LARGEUR,
  carteEnCache,
  composerCarte,
  hauteurPhoto,
  photoDepuisOctets,
  limiter,
  robotHorizontal,
  robotApercu,
  texteCarte,
  versionCarte,
  type ContenuCarte,
} from "@/lib/server/carte-partage";

const article: ContenuCarte = {
  titre: "Kwilu : l’Association Solidarité Bagata-Bandundu formule ses vœux au gouverneur",
  chapeau: "Une description courte de l’article, avec des accents : é, è, ç, œ.",
  badge: "Société",
  publie_le: "2026-12-26T10:00:00.000Z",
  image: undefined,
};

/** Photo bruitée (pire cas de poids) dont les quatre bords sont verts. */
async function photoBordee(largeur: number, hauteur: number) {
  const brut = Buffer.alloc(largeur * hauteur * 3);
  const b = Math.round(Math.min(largeur, hauteur) * 0.03);
  for (let y = 0; y < hauteur; y++)
    for (let x = 0; x < largeur; x++) {
      const bord = x < b || y < b || x >= largeur - b || y >= hauteur - b;
      const p = bord ? [0, 255, 0] : [100, 0, 120].map((v) => v + Math.random() * 60);
      brut.set(p, (y * largeur + x) * 3);
    }
  return sharp(brut, { raw: { width: largeur, height: hauteur, channels: 3 } }).webp({ quality: 90 }).toBuffer();
}

async function lire(jpeg: Buffer) {
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([CARTE_LARGEUR, CARTE_HAUTEUR]);
  expect((await sharp(jpeg).metadata()).format).toBe("jpeg");
  expect(jpeg.length).toBeLessThanOrEqual(APERCU_POIDS_MAX);
  return (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3));
}
const vert = ([r, g, b]: number[]) => g > 180 && r < 90 && b < 90;

describe("composition de la carte", () => {
  it("photo 4:3 : entière, les quatre bords sont visibles", async () => {
    const px = await lire(await composerCarte(article, await photoBordee(1600, 1200)));
    expect([px(600, 6), px(600, 893), px(6, 450), px(1193, 450)].every(vert)).toBe(true);
  });
  it("photo verticale : toute la largeur, sans bandes sur les côtés", async () => {
    const px = await lire(await composerCarte(article, await photoBordee(900, 1600)));
    expect([px(6, 500), px(1193, 500)].every(vert)).toBe(true);
  });
  it("panorama et petite photo", async () => {
    await lire(await composerCarte(article, await photoBordee(2000, 500)));
    await lire(await composerCarte(article, await photoBordee(320, 240)));
  });
  it("sans photo : panneau marine du média", async () => {
    const px = await lire(await composerCarte(article, null));
    const [r, g, b] = px(30, 30);
    expect(r < 20 && g < 45 && b > 60).toBe(true);
  });
  it("photo hors du site ou illisible : carte de secours, signalée incomplète", async () => {
    for (const image of ["https://autre.site/a.jpg", "/Assets/inexistante.jpg"]) {
      const carte = await carteEnCache("essai", { ...article, image });
      expect(carte.complete).toBe(false);
      await lire(carte.jpeg);
    }
  });
  it("hauteur de la photo : 900 à 1000 px", () => {
    expect(hauteurPhoto(4 / 3)).toBe(900);
    expect(hauteurPhoto(16 / 9)).toBe(900);
    expect(hauteurPhoto(3 / 4)).toBe(1000);
  });
});

describe("photo 4:3 pour l'aperçu d'un lien", () => {
  it("1200 × 900, pleine image : 4:3 entière, verticale sans bandes", async () => {
    for (const [l, h] of [[1600, 1200], [900, 1600], [2000, 1000]]) {
      const jpeg = await photoDepuisOctets(await photoBordee(l, h));
      const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([1200, 900]);
      expect(jpeg.length).toBeLessThanOrEqual(APERCU_POIDS_MAX);
      const px = (x: number, y: number) => Array.from(data.subarray((y * 1200 + x) * 3, (y * 1200 + x) * 3 + 3));
      const bords = l / h <= 4 / 3 ? [px(6, 450), px(1193, 450)] : [px(600, 6), px(600, 893)];
      expect(bords.every(vert)).toBe(true);
      if (l / h === 4 / 3) expect([px(600, 6), px(600, 893)].every(vert)).toBe(true);
    }
  });
});

describe("texte et version", () => {
  it("lettres stylées normalisées, émojis retirés, accents gardés", () => {
    expect(texteCarte("𝐊𝐢𝐤𝐰𝐢𝐭 : l’œuvre  à Bagata 👇")).toBe("Kikwit : l’œuvre à Bagata");
  });
  it("texte trop long : coupé entre deux mots, jamais au milieu", () => {
    expect(limiter("un titre court", 50)).toBe("un titre court");
    expect(limiter("le gouverneur retrouve sa province, après un séjour", 38)).toBe("le gouverneur retrouve sa province…");
  });
  it("l'adresse change avec la photo, le titre, la rubrique ou la description", () => {
    const v = versionCarte(article);
    expect(versionCarte({ ...article })).toBe(v);
    for (const autre of [{ image: "/b.webp" }, { titre: "Autre" }, { badge: "Sport" }, { chapeau: "Autre" }]) {
      expect(versionCarte({ ...article, ...autre })).not.toBe(v);
    }
  });
});

describe("choix de l'image selon la plateforme", () => {
  it("Facebook, LinkedIn et X : horizontale ; WhatsApp, Telegram et les autres : photo 4:3", () => {
    for (const a of ["facebookexternalhit/1.1", "LinkedInBot/1.0", "Twitterbot/1.0"]) expect(robotHorizontal(a)).toBe(true);
    for (const a of ["WhatsApp/2.23.20.0", "TelegramBot (like TwitterBot)", "Mozilla/5.0", ""]) expect(robotHorizontal(a)).toBe(false);
    expect(robotApercu("WhatsApp/2.23.20.0") && robotApercu("TelegramBot")).toBe(true);
    expect(robotApercu("Mozilla/5.0")).toBe(false);
  });
  it("la page déclare la photo 4:3 et garde la carte X horizontale", () => {
    const src = readFileSync(path.resolve(__dirname, "../../src/app/article/[slug]/page.tsx"), "utf8");
    expect(src).toMatch(/\.photo\.jpg\?v=\$\{versionPhotoPartage\(photo43\)\}/);
    expect(src).toMatch(/images: \[horizontal \? image : photo\]/);
    expect(src).toMatch(/images: \[\{ url: image\.url, alt: image\.alt \}\]/);
  });
});
