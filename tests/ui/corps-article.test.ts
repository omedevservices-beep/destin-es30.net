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

// ---------------------------------------------------------------------
// Tribunes (2026-12-25) : intertitres, listes, séparation, exergue,
// signature personnelle et localisation — sans toucher au texte de l'auteur.
// ---------------------------------------------------------------------
import { readFileSync } from "node:fs";
import path from "node:path";
import { metaDe } from "@/lib/corps-article";

describe("mise en forme des tribunes", () => {
  const texte = readFileSync(path.resolve(__dirname, "../fixtures/tribune-mise-en-forme.txt"), "utf8").replace(/\r\n/g, "\n").trim();

  it("aller-retour éditeur : texte identique, caractère pour caractère", () => {
    expect(versTexte(versDoc(texte))).toBe(texte);
  });

  it("structure lue : intertitre, liste de 5 éléments, séparation, exergues, paragraphes", () => {
    const { blocs } = lireCorps(versDoc(texte));
    const compte = (t: string) => blocs.filter((b) => b.type === t).length;
    expect(compte("intertitre")).toBe(1);
    expect(compte("separateur")).toBe(1);
    expect(compte("citation")).toBe(0); // aucune exigence transformée en citation
    const liste = blocs.find((b) => b.type === "liste");
    expect(liste && liste.type === "liste" && liste.elements.length).toBe(5);
    expect(blocs.filter((b) => b.type === "paragraphe" && b.emphase).length).toBe(3);
    // La séparation précède l'intertitre de la partie « audit »
    const i = blocs.findIndex((b) => b.type === "separateur");
    expect(blocs[i + 1]).toEqual({ type: "intertitre", texte: "EXIGENCE DE TRANSPARENCE : POUR UN AUDIT INDÉPENDANT DE LA TASK FORCE" });
  });

  it("aucun mot perdu : tout le texte de l'auteur se retrouve dans les blocs", () => {
    const { blocs } = lireCorps(versDoc(texte));
    const lu = blocs.flatMap((b) => (b.type === "liste" ? b.elements : "texte" in b ? [b.texte] : [])).join(" ");
    const mots = (t: string) => t.replace(/^##\s|^- |\*\*|^---$/gm, "").split(/\s+/).filter(Boolean);
    expect(mots(lu)).toEqual(mots(texte));
  });

  it("signature et lieu : stockés, relus, bornés et contrôlés par le serveur", () => {
    const doc = versDoc("Texte.", [], { signature: { nom: "Prince Kinana", fonction: "Président du MND" }, lieu: "Kinshasa" });
    expect(metaDe(doc)).toEqual({ signature: { nom: "Prince Kinana", fonction: "Président du MND" }, lieu: "Kinshasa" });
    expect(lireCorps(doc)).toMatchObject({ signature: { nom: "Prince Kinana" }, lieu: "Kinshasa" });
    expect(erreurPhotosContenu(doc)).toBeNull();
    expect(erreurPhotosContenu({ attrs: { signature: { nom: "X" } } })).toMatch(/signature/);
    expect(erreurPhotosContenu({ attrs: { lieu: "x".repeat(81) } })).toMatch(/lieu/);
    // Sans signature ni lieu : ancien format strict (pas d'attrs)
    expect(versDoc("Texte.", [], {})).not.toHaveProperty("attrs");
  });

  it("formats TipTap standards lus (heading, bulletList, horizontalRule, gras)", () => {
    const { blocs } = lireCorps({
      type: "doc",
      content: [
        { type: "horizontalRule" }, // ignorée en tête
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Titre" }] },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "a" }] }] }] },
        { type: "horizontalRule" },
        { type: "horizontalRule" }, // pas deux séparations à la suite
        { type: "paragraph", content: [{ type: "text", text: "Fort", marks: [{ type: "bold" }] }] },
      ],
    });
    expect(blocs).toEqual([
      { type: "intertitre", texte: "Titre" },
      { type: "liste", elements: ["a"] },
      { type: "separateur" },
      { type: "paragraphe", texte: "Fort", emphase: true },
    ]);
  });
});
