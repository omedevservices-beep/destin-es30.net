// =====================================================================
// Cadrage des photos sur le site (2026-12-25, demande du fondateur :
// « le cadre doit s'adapter à la photographie ») — règles verrouillées :
//  - plus aucune bande floue (ni copie floutée, ni photo réduite au centre) ;
//  - les dimensions réelles viennent de la table medias et sont transmises au
//    navigateur (attributs width/height, largeur exacte dans le srcset) ;
//  - photo verticale : largeur calculée d'après ses proportions ;
//  - rangées de photos : largeur proportionnelle au format de chaque photo ;
//  - cartes à cadre fixe : remplissage, cadrage au tiers haut des verticales.
// =====================================================================
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { variantesImage } from "@/lib/images";
import { ratioPhoto } from "@/components/PhotosArticle";

const lire = (f: string) => readFileSync(path.resolve(__dirname, "../..", f), "utf8");

describe("variantes d'image annoncées au navigateur", () => {
  const url = "https://projet.supabase.co/storage/v1/object/public/medias/a.webp";
  it("largeur réelle annoncée quand elle est connue (sinon 1600, taille maximale du traitement)", () => {
    expect(variantesImage(url, 720)).toBe("https://projet.supabase.co/storage/v1/object/public/medias/thumbs/a.webp 400w, " + url + " 720w");
    expect(variantesImage(url, 300)).toBe("https://projet.supabase.co/storage/v1/object/public/medias/thumbs/a.webp 300w, " + url + " 300w");
    expect(variantesImage(url)).toBe("https://projet.supabase.co/storage/v1/object/public/medias/thumbs/a.webp 400w, " + url + " 1600w");
  });
});

describe("proportions des photos", () => {
  it("connues seulement avec deux dimensions positives", () => {
    expect(ratioPhoto({ largeur: 810, hauteur: 1080 })).toBeCloseTo(0.75, 5);
    expect(ratioPhoto({})).toBeNull();
    expect(ratioPhoto({ largeur: 0, hauteur: 100 })).toBeNull();
  });
});

describe("composants : le cadre s'adapte à la photo", () => {
  it("SafeImage : plus de copie floutée ni de photo « entière » réduite ; cadrage au tiers haut", () => {
    const src = lire("src/components/SafeImage.tsx");
    expect(src).not.toMatch(/blur-xl/);
    expect(src).not.toMatch(/photo-entiere/);
    expect(src).toMatch(/objectPosition: "50% 30%"/);
    expect(src).toMatch(/width=\{current === src \? largeur : undefined\}/);
  });
  it("PhotosArticle : verticale à largeur calculée, rangée proportionnelle", () => {
    const src = lire("src/components/PhotosArticle.tsx");
    expect(src).toMatch(/width: `min\(100%, calc\(\$\{hauteurMaxVh\}vh \* \$\{ratio\.toFixed\(4\)\}\)\)`/);
    expect(src).toMatch(/flex: `\$\{ratio\} 1 0%`/);
  });
  it("lecture des articles : dimensions de la photo à la une jointes depuis medias", () => {
    const src = lire("src/lib/server/contenu.ts");
    expect(src).toMatch(/LEFT JOIN medias m ON m\.chemin = substring\(a\.image_url from '\/medias\/\(\[\^\?#\]\+\)\$'\)/);
    expect(src).toMatch(/photos: await avecDimensions\(article\.photos\)/);
  });
});
