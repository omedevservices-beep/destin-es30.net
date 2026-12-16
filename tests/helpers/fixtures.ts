// =====================================================================
// Fixtures partagées — cast de comptes de test. Emails FIXES : tous les
// fichiers partagent la même base et réutilisent le même casting (un
// seul directeur général est autorisé par la contrainte du cahier).
// =====================================================================
import { randomUUID } from "node:crypto";
import { creerArticle, creerUtilisateur, type Compte } from "./db";

export type Cast = {
  dg: Compte;
  rec: Compte;
  j1: Compte;
  j2: Compte;
  mod: Compte;
  lecteur: Compte;
  lecteurBanni: Compte;
  inactif: Compte;
};

export async function creerCast(db: string): Promise<Cast> {
  const [dg, rec, j1, j2, mod, lecteur, lecteurBanni, inactif] = await Promise.all([
    creerUtilisateur(db, { email: "dg@test.local", nom: "Directeur test", role: "directeur_general" }),
    creerUtilisateur(db, { email: "rec@test.local", nom: "Rédacteur test", role: "redacteur_en_chef" }),
    creerUtilisateur(db, { email: "j1@test.local", nom: "Journaliste1 test", role: "journaliste" }),
    creerUtilisateur(db, { email: "j2@test.local", nom: "Journaliste2 test", role: "journaliste" }),
    creerUtilisateur(db, { email: "mod@test.local", nom: "Modérateur test", role: "moderateur" }),
    creerUtilisateur(db, { email: "lec@test.local", nom: "Lecteur test", role: "lecteur" }),
    creerUtilisateur(db, { email: "ban@test.local", nom: "Lecteur banni test", role: "lecteur", banni: true }),
    creerUtilisateur(db, { email: "ina@test.local", nom: "Compte inactif test", role: "journaliste", actif: false }),
  ]);
  return { dg, rec, j1, j2, mod, lecteur, lecteurBanni, inactif };
}

let compteurSlug = 0;
export function slugUnique(prefix = "art"): string {
  compteurSlug += 1;
  return `${prefix}-${randomUUID().slice(0, 8)}-${compteurSlug}`;
}

export { creerArticle };

/** Attends que l'article existe (réutilisable). */
export async function articleDe(
  db: string,
  auteur: Compte,
  opts: {
    statut?: string;
    rubrique?: string;
    publieLe?: Date | null;
    urgent?: boolean;
    titre?: string;
  } = {},
): Promise<string> {
  return creerArticle(db, {
    slug: slugUnique(),
    auteurId: auteur.id,
    statut: opts.statut,
    rubriqueSlug: opts.rubrique,
    publieLe: opts.publieLe,
    titre: opts.titre ?? "Article de test RLS",
    chapo: "Chapô de test suffisamment long pour satisfaire les contraintes.",
  });
}
