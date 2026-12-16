// Règle commune de l'adresse d'image (éditeur + API) : URL HTTP(S) ou chemin du site.
import { describe, expect, it } from "vitest";
import { imageAcceptee } from "@/lib/images";
import { schemaArticleMaj } from "@/lib/server/zod";

describe("adresse de la photo d'un article", () => {
  it("accepte les URL HTTP(S) et les chemins du site", () => {
    for (const ok of ["https://exemple.org/a.jpg", "http://exemple.org/a.webp", "/Assets/hero/hero2.webp", "/uploads/medias/2026/12/x-1.avif"]) {
      expect(imageAcceptee(ok), ok).toBe(true);
    }
  });

  it("refuse les autres schémas, les chemins vers un autre site et les remontées", () => {
    for (const ko of ["javascript:alert(1)", "data:image/png;base64,AAAA", "//evil.example/a.jpg", "/../etc/passwd", "/a/../../b.jpg", "Assets/x.jpg", "ftp://x/a.jpg", "/a b.jpg", "/a\\b.jpg"]) {
      expect(imageAcceptee(ko), ko).toBe(false);
    }
  });

  it("l'API accepte un article de démonstration à image locale (avec texte alternatif)", () => {
    const r = schemaArticleMaj.safeParse({ image_url: "/Assets/hero/hero4.webp", image_alt: "Visuel de la rédaction" });
    expect(r.success).toBe(true);
  });

  it("l'API refuse toujours une image sans texte alternatif", () => {
    const r = schemaArticleMaj.safeParse({ image_url: "/Assets/hero/hero4.webp" });
    expect(r.success).toBe(false);
  });
});

describe("messages de validation", () => {
  it("sont en français", () => {
    const r = schemaArticleMaj.safeParse({ titre: 42 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toMatch(/Entrée invalide|attendu/i);
  });
});
