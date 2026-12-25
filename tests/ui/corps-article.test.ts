// =====================================================================
// Corps d'article (2026-12-25) — citations dans le texte et 4 photos.
// Règles verrouillées :
//  - un article existant (paragraphes TipTap seuls) se lit EXACTEMENT
//    comme avant, et l'éditeur le réenregistre à l'identique ;
//  - une citation reste à l'endroit où le journaliste l'a placée, avec
//    son texte exact, le nom et la fonction de la personne ;
//  - seul le premier paragraphe « … » d'un ancien article devient une
//    citation (jamais tous les paragraphes), et il reste à sa place ;
//  - 4 photos au plus (la une + 3), mêmes règles d'adresse et de texte
//    alternatif que la photo à la une, contrôlées aussi par l'API ;
//  - réorganiser ou retirer une photo garde les repères [photo N] justes.
// =====================================================================
import { describe, expect, it } from "vitest";
import {
  echangerMarqueurs,
  erreurPhotosContenu,
  lireCorps,
  photosDe,
  photosPlacees,
  retirerMarqueur,
  texteCitation,
  versDoc,
  versTexte,
} from "@/lib/corps-article";
import { schemaArticleMaj } from "@/lib/server/zod";

/** Ancien format : document TipTap fait de paragraphes seulement. */
const ancien = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Premier paragraphe." }] },
    { type: "paragraph", content: [{ type: "text", text: "Second paragraphe." }] },
  ],
};

const photo = (n: number) => ({ url: `/uploads/photo-${n}.webp`, alt: `Photo numéro ${n}`, legende: `Légende ${n}`, credit: `Crédit ${n}` });

describe("compatibilité avec les articles déjà publiés", () => {
  it("lit un ancien article comme avant (paragraphes, aucune photo en plus)", () => {
    expect(lireCorps(ancien)).toEqual({
      blocs: [
        { type: "paragraphe", texte: "Premier paragraphe." },
        { type: "paragraphe", texte: "Second paragraphe." },
      ],
      photos: [],
    });
  });

  it("aller-retour éditeur sans changement : même document stocké, sans attrs", () => {
    expect(versDoc(versTexte(ancien))).toEqual(ancien);
  });

  it("formats tolérés en lecture : texte brut, { blocs }, { texte }, nœuds texte", () => {
    expect(lireCorps("Texte brut").blocs).toEqual([{ type: "paragraphe", texte: "Texte brut" }]);
    expect(lireCorps({ blocs: ["A", " ", "B"] }).blocs.map((b) => b.type === "paragraphe" && b.texte)).toEqual(["A", "B"]);
    expect(lireCorps({ texte: "Seul" }).blocs).toHaveLength(1);
    expect(lireCorps({ type: "doc", content: [{ type: "text", text: "Nu" }] }).blocs).toEqual([{ type: "paragraphe", texte: "Nu" }]);
    expect(lireCorps(null)).toEqual({ blocs: [], photos: [] });
  });

  it("règle historique : seul le PREMIER paragraphe « … » devient citation, à sa place", () => {
    const doc = versDoc("Intro.\n\n« Première déclaration »\n\nMilieu.\n\n« Seconde déclaration »\n\nFin.");
    const { blocs } = lireCorps(doc);
    expect(blocs.map((b) => b.type)).toEqual(["paragraphe", "citation", "paragraphe", "paragraphe", "paragraphe"]);
    expect(blocs[1]).toEqual({ type: "citation", texte: "Première déclaration" });
    // Un paragraphe « … » reste un paragraphe dans l'éditeur (pas de retouche silencieuse)
    expect(versTexte(doc)).toContain("« Première déclaration »");
  });
});

describe("citations dans le corps", () => {
  it("insère texte exact, nom et fonction, puis les relit au même endroit", () => {
    const bloc = texteCitation("Nous allons poursuivre\nles efforts.", "Jean Mbala", "gouverneur du Kwilu");
    expect(bloc).toBe("> Nous allons poursuivre les efforts.\n> — Jean Mbala, gouverneur du Kwilu");
    const doc = versDoc(`Le gouverneur a déclaré :\n\n${bloc}\n\nLa séance a été levée.`);
    const { blocs } = lireCorps(doc);
    expect(blocs).toEqual([
      { type: "paragraphe", texte: "Le gouverneur a déclaré :" },
      { type: "citation", texte: "Nous allons poursuivre les efforts.", auteur: "Jean Mbala", fonction: "gouverneur du Kwilu" },
      { type: "paragraphe", texte: "La séance a été levée." },
    ]);
  });

  it("citation sans nom ni fonction, et fonction contenant une virgule", () => {
    expect(lireCorps(versDoc("> Simple phrase.")).blocs).toEqual([{ type: "citation", texte: "Simple phrase.", auteur: undefined, fonction: undefined }]);
    const b = lireCorps(versDoc("> Texte.\n> — Marie Kanku, ministre, porte-parole")).blocs[0];
    expect(b).toMatchObject({ auteur: "Marie Kanku", fonction: "ministre, porte-parole" });
  });

  it("une citation explicite désactive la règle historique « … »", () => {
    const { blocs } = lireCorps(versDoc("« Pas une citation »\n\n> Vraie citation"));
    expect(blocs.map((b) => b.type)).toEqual(["paragraphe", "citation"]);
  });

  it("aller-retour éditeur d'une citation : texte identique", () => {
    const texte = "Avant.\n\n> Déclaration exacte.\n> — Nom Prénom, fonction\n\nAprès.";
    expect(versTexte(versDoc(texte))).toBe(texte);
  });

  it("une ligne « > » isolée au milieu d'un paragraphe ne crée pas de citation", () => {
    expect(lireCorps(versDoc("Ligne normale\n> pas une citation")).blocs[0].type).toBe("paragraphe");
  });
});

describe("photos 2 à 4", () => {
  it("stocke les photos dans attrs, les relit et place [photo N] dans le texte", () => {
    const doc = versDoc("Paragraphe.\n\n[photo 3]\n\nSuite.", [photo(2), photo(3), photo(4)]);
    const { blocs, photos } = lireCorps(doc);
    expect(photos).toHaveLength(3);
    expect(photos[1]).toEqual(photo(3));
    expect(blocs.map((b) => b.type)).toEqual(["paragraphe", "photo", "paragraphe"]);
    expect([...photosPlacees(blocs)]).toEqual([3]);
    expect(versTexte(doc)).toBe("Paragraphe.\n\n[photo 3]\n\nSuite.");
  });

  it("ignore un repère sans photo, un repère en double, et une photo invalide", () => {
    const doc = versDoc("[photo 2]\n\n[photo 2]\n\n[photo 4]", [photo(2)]);
    expect(lireCorps(doc).blocs).toEqual([{ type: "photo", numero: 2 }]);
    expect(photosDe({ attrs: { photos: [{ url: "javascript:alert(1)", alt: "xxx" }, { url: "/a.webp", alt: "x" }] } })).toEqual([]);
  });

  it("3 photos supplémentaires au maximum (4 avec la une)", () => {
    expect(photosDe({ attrs: { photos: [photo(1), photo(2), photo(3), photo(4)] } })).toHaveLength(3);
    expect(erreurPhotosContenu({ type: "doc", content: [], attrs: { photos: [photo(1), photo(2), photo(3), photo(4)] } })).toMatch(/4 photos au maximum/);
  });

  it("contrôle serveur : adresse et texte alternatif obligatoires", () => {
    expect(erreurPhotosContenu(ancien)).toBeNull();
    expect(erreurPhotosContenu(versDoc("x", [photo(2)]))).toBeNull();
    expect(erreurPhotosContenu({ attrs: { photos: [{ url: "//autre.site/x.jpg", alt: "Photo" }] } })).toMatch(/photo 2/);
    expect(erreurPhotosContenu({ attrs: { photos: [{ url: "/x.webp", alt: "a" }] } })).toMatch(/texte alternatif/);
    expect(erreurPhotosContenu({ attrs: "n'importe quoi" })).toMatch(/invalide/);
  });

  it("l'API (zod) refuse une photo invalide et accepte un contenu valide", () => {
    expect(schemaArticleMaj.safeParse({ contenu: versDoc("Texte", [photo(2)]) }).success).toBe(true);
    expect(schemaArticleMaj.safeParse({ contenu: { type: "doc", content: [], attrs: { photos: [{ url: "ftp://x", alt: "Photo" }] } } }).success).toBe(false);
  });

  it("réorganiser : les repères suivent leur photo", () => {
    expect(echangerMarqueurs("A\n\n[photo 2]\n\nB\n\n[photo 3]", 2, 3)).toBe("A\n\n[photo 3]\n\nB\n\n[photo 2]");
  });

  it("retirer : le repère disparaît et les numéros suivants se décalent", () => {
    expect(retirerMarqueur("A\n\n[photo 2]\n\nB\n\n[photo 4]", 2)).toBe("A\n\nB\n\n[photo 3]");
    expect(retirerMarqueur("[photo 3]", 3)).toBe("");
  });
});
