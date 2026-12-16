/* ============================================================
   Constantes UI du back-office + types des lignes d'API.
   TOUTES les données viennent des API (voir src/lib/client-api.ts) ;
   aucune donnée n'est simulée ni stockée en localStorage hors
   session (profil + JWT).
   ============================================================ */
import type { Session } from "./types";

export type { Session };

/* ---------- Libellés de rôles (matrice du cahier §3.3) ---------- */
export const ROLE_LABEL: Record<string, string> = {
  directeur_general: "Directeur général",
  redacteur_en_chef: "Rédacteur en chef",
  journaliste: "Journaliste",
  moderateur: "Modérateur",
  lecteur: "Lecteur",
};

export const STATUT_LABEL: Record<string, string> = {
  brouillon: "Brouillon",
  en_relecture: "En relecture",
  publie: "Publié",
  retire: "Retiré",
  en_attente: "En attente",
  approuve: "Approuvé",
  refuse: "Refusé",
  signale: "Signalé",
  masque: "Masqué",
};

/** Droits d'action (le serveur re-vérifie toujours). */
export function peutPublier(role?: string): boolean {
  return role === "directeur_general" || role === "redacteur_en_chef";
}

export function peutModérer(role?: string): boolean {
  return (
    role === "directeur_general" ||
    role === "redacteur_en_chef" ||
    role === "journaliste" ||
    role === "moderateur"
  );
}

export function estDirection(role?: string): boolean {
  return role === "directeur_general" || role === "redacteur_en_chef";
}

export function estDirecteur(role?: string): boolean {
  return role === "directeur_general";
}

/* ---------- Lignes renvoyées par les API du back-office ---------- */

/** GET /api/articles (avec JWT : brouillons visibles + tout pour la direction) */
export type ArticleListe = {
  id: string;
  slug: string;
  titre: string;
  chapo: string;
  type: "fait" | "opinion" | "analyse";
  urgent: boolean;
  vues: number;
  statut: "brouillon" | "en_relecture" | "publie" | "retire";
  publie_le: string | null;
  rectifie_le: string | null;
  cree_le: string;
  modifie_le: string;
  rubrique_slug: string;
  rubrique_nom: string;
  auteur_nom: string | null;
};

/** GET /api/comments?statut= (modération) */
export type CommentaireAdmin = {
  id: string;
  contenu: string;
  statut: string;
  cree_le: string;
  parent_id: string | null;
  auteur: string;
};

/** GET /api/users (direction) */
export type UtilisateurAdmin = {
  id: string;
  nom_complet: string;
  email: string | null;
  role: string;
  actif: boolean;
  banni: boolean;
  telephone: string | null;
  cree_le: string;
  articles: string | number;
};

/** GET /api/push/envois (direction) */
export type EnvoiAdmin = {
  id: string;
  titre: string;
  chapo_140: string;
  rubrique: string | null;
  urgent: boolean;
  statut: string;
  cree_le: string;
  envoye_le: string | null;
  clics: number;
  article_slug: string | null;
  destinataires: string | number;
};
