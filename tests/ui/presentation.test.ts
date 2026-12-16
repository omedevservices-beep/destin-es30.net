// =====================================================================
// Présentation publique — règles verrouillées par la refonte :
//  1. dates et heures affichées dans le fuseau de la rédaction (Kinshasa),
//     quel que soit le fuseau du serveur ;
//  2. réseaux sociaux : aucune adresse vide ou non https n'est affichée
//     (plus jamais de lien mort « # ») ;
//  3. palette : chaque couple texte/fond utilisé passe WCAG AA (≥ 4,5:1).
// =====================================================================
import { describe, expect, it, vi } from "vitest";
import { formatDate, formatHeure } from "@/lib/utils";

describe("dates affichées dans le fuseau de Kinshasa", () => {
  it("23:30 UTC le 31 décembre devient 00:30 le 1er janvier à Kinshasa", () => {
    const iso = "2026-12-31T23:30:00Z";
    expect(formatHeure(iso)).toBe("00:30");
    expect(formatDate(iso)).toBe("01 Jan 2027");
  });
  it("une heure ordinaire est décalée de +1 h", () => {
    expect(formatHeure("2026-12-13T04:03:00Z")).toBe("05:03");
    expect(formatDate("2026-12-13T04:03:00Z")).toBe("13 Déc 2026");
  });
});

describe("réseaux sociaux configurables", () => {
  it("seules les adresses https renseignées sont gardées", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_RESEAU_FACEBOOK", "https://www.facebook.com/exemple");
    vi.stubEnv("NEXT_PUBLIC_RESEAU_X", "");
    vi.stubEnv("NEXT_PUBLIC_RESEAU_LINKEDIN", "javascript:alert(1)");
    vi.stubEnv("NEXT_PUBLIC_RESEAU_YOUTUBE", "#");
    vi.stubEnv("NEXT_PUBLIC_RESEAU_WHATSAPP", "http://non-chiffre.example");
    const { RESEAUX } = await import("@/lib/reseaux");
    expect(RESEAUX.map((r) => r.nom)).toEqual(["Facebook"]);
    vi.unstubAllEnvs();
  });
});

// --- Contraste WCAG 2.x : luminance relative puis rapport (L1 + 0,05) / (L2 + 0,05)
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contraste(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

describe("palette : contrastes WCAG AA", () => {
  const BLANC = "#ffffff";
  // [texte, fond, usage]
  const COUPLES: [string, string, string][] = [
    [BLANC, "#011854", "navigation et pied de page"],
    [BLANC, "#012a7a", "survol sur marine"],
    [BLANC, "#cb0205", "badges et boutons rouges"],
    [BLANC, "#a30204", "survol des boutons rouges"],
    [BLANC, "#0151d2", "boutons bleu roi"],
    ["#0151d2", BLANC, "liens"],
    ["#cb0205", BLANC, "liens de pagination"],
    ["#011854", "#f6cb09", "texte sur jaune"],
    ["#1a1f2e", BLANC, "texte courant"],
    ["#5b6475", BLANC, "texte secondaire"],
    ["#5b6475", "#f3f6fb", "texte secondaire sur fond doux"],
    ["#c9d6ee", "#011854", "texte secondaire du pied de page"],
    ["#5cb1f7", "#011854", "accent ciel sur marine"],
  ];
  it.each(COUPLES)("%s sur %s (%s) ≥ 4,5:1", (texte, fond) => {
    expect(contraste(texte, fond)).toBeGreaterThanOrEqual(4.5);
  });
});
