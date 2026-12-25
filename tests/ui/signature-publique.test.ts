// =====================================================================
// Signature publique unique (décision du fondateur, 2026-12-25) :
//  - « By Rédaction | 25 Déc 2026 | 08:17 », dans cet ordre, partout ;
//  - seule une tribune (type « opinion ») signée garde le nom de son auteur ;
//  - un visiteur non connecté ne reçoit jamais le nom ni l'identifiant du
//    compte qui a rédigé ou publié l'article (API publiques).
// =====================================================================
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SIGNATURE_PUBLIQUE, masquerCompteAuteur, signatureAffichee } from "@/lib/signature";

const lire = (f: string) => readFileSync(path.resolve(__dirname, "../..", f), "utf8");
const sig = { nom: "Auteur Fictif", fonction: "Président fictif" };

describe("signature affichée", () => {
  it("tribune (opinion) signée : le nom de l'auteur est gardé", () => {
    expect(signatureAffichee("opinion", sig)).toEqual(sig);
  });
  it("fait ou analyse : jamais de nom, même si une signature a été saisie", () => {
    expect(signatureAffichee("fait", sig)).toBeUndefined();
    expect(signatureAffichee("analyse", sig)).toBeUndefined();
  });
  it("opinion sans signature, ou nom vide : Rédaction", () => {
    expect(signatureAffichee("opinion", undefined)).toBeUndefined();
    expect(signatureAffichee("opinion", { nom: "  " })).toBeUndefined();
    expect(SIGNATURE_PUBLIQUE).toBe("Rédaction");
  });
});

describe("API publiques : compte auteur masqué", () => {
  it("le nom du compte est remplacé et l'identifiant retiré", () => {
    const ligne = masquerCompteAuteur({ slug: "a", auteur_nom: "Compte Fictif", auteur_id: "11111111-1111-1111-1111-111111111111" });
    expect(ligne).toEqual({ slug: "a", auteur_nom: "Rédaction" });
  });
  it("les deux routes publiques appliquent le masque aux visiteurs non connectés", () => {
    expect(lire("src/app/api/articles/route.ts")).toMatch(/session \? articles\.rows : articles\.rows\.map\(masquerCompteAuteur\)/);
    expect(lire("src/app/api/articles/[slug]/route.ts")).toMatch(/session \? lignes\.rows\[0\] : masquerCompteAuteur\(lignes\.rows\[0\]\)/);
  });
});

describe("ordre de la signature sur les pages", () => {
  it("page article : By … | date | heure, puis le lieu éventuel", () => {
    const src = lire("src/app/article/[slug]/page.tsx");
    const i = src.indexOf("By {article.auteur} |");
    expect(i).toBeGreaterThan(0);
    expect(src.indexOf("formatHeure(article.publie_le)", i)).toBeGreaterThan(i);
    expect(src.indexOf("article.lieu &&", i)).toBeGreaterThan(src.indexOf("formatHeure(article.publie_le)", i));
    expect(src).not.toMatch(/\bLe\{" "\}/);
  });
  it("lecture des articles : la signature passe par la règle unique", () => {
    expect(lire("src/lib/server/contenu.ts")).toMatch(/signatureAffichee\(l\.type, signatureSaisie\)/);
  });
});

describe("cache public après une mise à jour", () => {
  it("la clé du cache contient la version de la forme des données", () => {
    const src = lire("src/lib/server/contenu.ts");
    expect(src).toMatch(/const FORME_CACHE = "2026-12-25-signature"/);
    expect(src).toMatch(/unstable_cache\(lecture, \["contenu", FORME_CACHE, cle\]/);
  });
});

describe("fin d'article de la rédaction", () => {
  it("« Rédaction : +243822909799 », numéro cliquable", () => {
    const src = lire("src/app/article/[slug]/page.tsx");
    expect(lire("src/lib/signature.ts")).toMatch(/TELEPHONE_REDACTION = "\+243822909799"/);
    expect(src).toMatch(/\{article\.auteur\} :\{" "\}\s*<a href=\{`tel:\$\{TELEPHONE_REDACTION\}`\}/);
  });
});
