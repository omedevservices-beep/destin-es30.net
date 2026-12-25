// =====================================================================
// Corrections du 2026-12-25 — règles verrouillées :
//  1. corps des articles : l'animation « Reveal » se déclenche au premier
//     pixel visible (seuil 0) — un bloc très haut ne reste plus invisible ;
//     sans JavaScript, une règle <noscript> rend les blocs visibles ;
//  2. signature publique uniforme « Rédaction » (affichage seulement) et
//     ligne « Le <date> | <heure> | By Rédaction » ;
//  3. partage : X (texte prérempli, compte de la rédaction crédité) et
//     Phoenix (nouvel onglet), sans retirer les plateformes existantes ;
//  4. points du carrousel Hero : actif rouge, inactifs gris pleins, contrastes.
// =====================================================================
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { SIGNATURE_PUBLIQUE, SIGNATURE_STRUCTUREE } from "@/lib/signature";
import { PHOTOS_HERO } from "@/lib/hero";
import { variantesImage } from "@/lib/images";

/** Lit un fichier source de l'application. */
const lire = (relatif: string) => readFileSync(path.resolve(__dirname, "../..", relatif), "utf8");

// --- Contraste WCAG 2.x (même calcul que presentation.test.ts)
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contraste = (a: string, b: string) => {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

describe("corps des articles toujours visible", () => {
  it("Reveal se déclenche au premier pixel (seuil 0), plus au seuil de 12 %", () => {
    const src = lire("src/components/Reveal.tsx");
    expect(src).toMatch(/threshold:\s*0\b/);
    expect(src).not.toMatch(/threshold:\s*0\.\d/);
  });
  it("sans JavaScript, les blocs Reveal sont affichés (règle <noscript>)", () => {
    const layout = lire("src/app/layout.tsx");
    expect(layout).toMatch(/<noscript>[\s\S]*\.reveal\{opacity:1!important/);
  });
});

describe("signature publique « Rédaction »", () => {
  it("la constante vaut « Rédaction » et l'article l'utilise", () => {
    expect(SIGNATURE_PUBLIQUE).toBe("Rédaction");
    expect(SIGNATURE_STRUCTUREE).toContain("Rédaction");
    const contenu = lire("src/lib/server/contenu.ts");
    // « Rédaction » par défaut ; seule une tribune / opinion signée garde le nom
    // de son auteur (demande du fondateur, 2026-12-25 : tribune de Prince Kinana)
    expect(contenu).toMatch(/auteur:\s*signature\?\.nom \?\? SIGNATURE_PUBLIQUE/);
  });
  // Format remplacé le 2026-12-25 par la règle unique « By Rédaction | <date> | <heure> »
  it("ligne d'attribution « By <signature> | <date> | <heure> »", () => {
    const page = lire("src/app/article/[slug]/page.tsx");
    expect(page).not.toMatch(/Par \{article\.auteur\} : le/);
    expect(page).toMatch(/By \{article\.auteur\} \|\{" "\}[\s\S]*\{formatDate\(article\.publie_le\)\} \| \{formatHeure\(article\.publie_le\)\}/);
    // Carte « à la une » de l'accueil : « By Rédaction | <date> | <heure> »
    const accueil = lire("src/app/page.tsx");
    expect(accueil).toMatch(/By <span[^>]*>\{article\.auteur\}<\/span> \|\{" "\}[\s\S]*\{formatDate\(article\.publie_le\)\} \| \{formatHeure\(article\.publie_le\)\}/);
    // Données structurées : la rédaction (organisation), pas un compte individuel
    expect(page).toMatch(/"@type": "Organization", name: SIGNATURE_STRUCTUREE/);
  });
});

describe("partage : X et Phoenix", () => {
  const src = lire("src/components/ShareButtons.tsx");
  it("X : URL et titre préremplis, compte de la rédaction crédité", () => {
    expect(src).toContain('const COMPTE_X_REDACTION = "MakwalaMul36005"');
    expect(src).toMatch(/https:\/\/x\.com\/intent\/post\?url=\$\{u\}&text=\$\{t\}&via=\$\{COMPTE_X_REDACTION\}/);
  });
  it("Phoenix : page de connexion dans un nouvel onglet, lien de l'article copié", () => {
    expect(src).toContain('const PHOENIX_CONNEXION = "https://phoenix-browser.com/account/login"');
    expect(src).toMatch(/href=\{PHOENIX_CONNEXION\}\s*target="_blank"\s*rel="noopener noreferrer"\s*onClick=\{versPhoenix\}/);
  });
  it("les plateformes existantes sont conservées", () => {
    for (const nom of ["Facebook", "X (Twitter)", "LinkedIn", "WhatsApp", "E-mail", "Copier le lien"]) {
      expect(src).toContain(nom);
    }
  });
  it("pilule Phoenix : texte blanc lisible (≥ 4,5:1)", () => {
    const css = lire("src/app/globals.css");
    const m = /\.btn-phoenix \{ background: (#[0-9a-f]{6}); \}/.exec(css);
    expect(m).not.toBeNull();
    expect(contraste(m![1], "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("points du carrousel Hero", () => {
  const css = lire("src/app/globals.css");
  it("inactifs gris pleins visibles (≥ 3:1 sur blanc), actif rouge", () => {
    const inactif = /\.hero-wrap \.dots button \{[\s\S]*?background: (#[0-9a-f]{6});/.exec(css);
    expect(inactif).not.toBeNull();
    expect(contraste(inactif![1], "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(css).toMatch(/\.hero-wrap \.dots button\.active \{\s*background: var\(--brand\);/);
  });
  it("un point par diapositive, cliquable, l'actif signalé", () => {
    const src = lire("src/components/HeroSlider.tsx");
    expect(src).toMatch(/onClick=\{\(\) => setIdx\(i\)\}/);
    expect(src).toMatch(/aria-current=\{i === idx \? "true" : undefined\}/);
  });
});

// ---------------------------------------------------------------------
// Second lot (2026-12-25) : Hero panoramique et icône X
// ---------------------------------------------------------------------

describe("Hero : images du dossier « nouveau », cadre 1080 × 399", () => {
  it("toutes les diapositives viennent de public/Assets/hero/nouveau et existent (avec leur copie 400 px)", () => {
    expect(PHOTOS_HERO.length).toBeGreaterThan(0);
    for (const p of PHOTOS_HERO) {
      expect(p.src).toMatch(/^\/Assets\/hero\/nouveau\/hero-n\d+-\d+\.webp$/);
      expect(existsSync(path.resolve(__dirname, "../../public", p.src.slice(1)))).toBe(true);
      expect(existsSync(path.resolve(__dirname, "../../public", p.src.slice(1).replace(/-\d+\.webp$/, "-400.webp")))).toBe(true);
      expect(p.alt.length).toBeGreaterThan(3);
    }
  });

  it("visuels « couvrir » au format du cadre (2 % près) : aucune bande, rien de rogné", async () => {
    const sharp = (await import("sharp")).default;
    for (const p of PHOTOS_HERO.filter((x) => x.ajustement === "couvrir")) {
      const m = await sharp(path.resolve(__dirname, "../../public", p.src.slice(1))).metadata();
      expect(Math.abs(m.width! / m.height! - 1080 / 399) / (1080 / 399)).toBeLessThan(0.02);
    }
    // 4e diapositive : version panoramique, plus de « contenir » (bandes bleues)
    expect(PHOTOS_HERO.every((x) => x.ajustement === "couvrir")).toBe(true);
  });

  it("srcset : copie 400 px pour les téléphones, largeur réelle pour le reste", () => {
    expect(variantesImage("/Assets/hero/nouveau/hero-n2-1600.webp")).toBe(
      "/Assets/hero/nouveau/hero-n2-400.webp 400w, /Assets/hero/nouveau/hero-n2-1600.webp 1600w",
    );
  });

  it("cadre panoramique 1080/399 ; image d'un autre format affichée entière (contain)", () => {
    const css = lire("src/app/globals.css");
    expect(css).toMatch(/\.slider \{[^}]*aspect-ratio: 1080 \/ 399/);
    expect(css).toMatch(/\.slide img\.hero-contenir \{ object-fit: contain;/);
    expect(lire("src/components/HeroSlider.tsx")).toMatch(/img\.ajustement === "contenir" \? "hero-contenir"/);
  });
});

describe("partage X : icône", () => {
  it("le bouton X affiche le logo X devant son libellé", () => {
    const src = lire("src/components/ShareButtons.tsx");
    expect(src).toMatch(/l\.cls === "btn-x" && \(\s*<svg viewBox="0 0 24 24"/);
  });
});
