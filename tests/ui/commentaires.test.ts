// Tests unitaires des protections du formulaire de commentaire
// (src/lib/server/commentaires.ts) : jeton signé, délai, expiration,
// séparation des jetons de vue, empreinte anonyme de l'auteur.
import { beforeAll, describe, expect, it } from "vitest";
import {
  DELAI_FORMULAIRE_MS,
  VALIDITE_FORMULAIRE_MS,
  empreinteAuteur,
  jetonCommentaire,
  verifierJetonCommentaire,
} from "@/lib/server/commentaires";
import { jetonVue } from "@/lib/server/vues";

beforeAll(() => {
  process.env.VUES_SECRET = "c".repeat(64); // secret de test uniquement
});

describe("jeton du formulaire de commentaire", () => {
  it("accepté après le délai minimal", () => {
    const j = jetonCommentaire("article-a", 1_000_000)!;
    expect(verifierJetonCommentaire("article-a", j.jeton, j.t, 1_000_000 + DELAI_FORMULAIRE_MS)).toBe("ok");
  });
  it("refusé si envoyé trop vite (robot)", () => {
    const j = jetonCommentaire("article-a", 1_000_000)!;
    expect(verifierJetonCommentaire("article-a", j.jeton, j.t, 1_000_500)).toBe("trop_tot");
  });
  it("refusé une fois périmé", () => {
    const j = jetonCommentaire("article-a", 1_000_000)!;
    expect(verifierJetonCommentaire("article-a", j.jeton, j.t, 1_000_000 + VALIDITE_FORMULAIRE_MS + 1)).toBe("expire");
  });
  it("refusé pour un autre article, une heure falsifiée ou sans jeton", () => {
    const j = jetonCommentaire("article-a", 1_000_000)!;
    expect(verifierJetonCommentaire("article-b", j.jeton, j.t, 1_100_000)).toBe("invalide");
    expect(verifierJetonCommentaire("article-a", j.jeton, j.t - 50_000, 1_100_000)).toBe("invalide");
    expect(verifierJetonCommentaire("article-a", undefined, undefined, 1_100_000)).toBe("invalide");
  });
  it("un jeton de VUE ne vaut jamais jeton de commentaire", () => {
    const v = jetonVue("article-a", 1_000_000)!;
    expect(verifierJetonCommentaire("article-a", v.jeton, v.t, 1_100_000)).toBe("invalide");
  });
});

describe("empreinte de l'auteur", () => {
  it("stable, anonyme, distincte selon la connexion ou le navigateur", () => {
    const a = empreinteAuteur("41.243.1.2", "Chrome")!;
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("41.243");
    expect(empreinteAuteur("41.243.1.2", "Chrome")).toBe(a);
    expect(empreinteAuteur("41.243.1.3", "Chrome")).not.toBe(a);
    expect(empreinteAuteur("41.243.1.2", "Firefox")).not.toBe(a);
  });
  it("sans secret : rien n'est possible (échec fermé)", () => {
    const avant = process.env.VUES_SECRET;
    process.env.VUES_SECRET = "";
    expect(jetonCommentaire("article-a")).toBeNull();
    expect(empreinteAuteur("1.2.3.4", "Chrome")).toBeNull();
    process.env.VUES_SECRET = avant;
  });
});
