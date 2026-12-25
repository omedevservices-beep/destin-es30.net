import type { BlocArticle, PhotoArticle, SignatureArticle } from "./corps-article";
/* ============================================================
   Types métier — conforme au cahier de charges (parties D & B)
   ============================================================ */

export type Role =
  | "directeur_general"
  | "redacteur_en_chef"
  | "journaliste"
  | "moderateur"
  | "lecteur";

export type StatutArticle = "brouillon" | "en_relecture" | "publie" | "retire";
export type TypeContenu = "fait" | "opinion" | "analyse";
export type StatutCommentaire = "en_attente" | "approuve" | "refuse" | "signale" | "masque";

export interface Profile {
  id: string;
  nom_complet: string;
  role: Role;
  telephone?: string;
  bio?: string;
  actif: boolean;
}

export interface Rubrique {
  slug: string;
  nom: string;
  description: string;
  couleur: string;
  ordre: number;
}

export interface Article {
  id: string;
  slug: string;
  titre: string;
  chapeau: string;
  /** Texte du corps (paragraphes et citations, sans mise en forme) */
  contenu: string[];
  /** Corps dans l'ordre de lecture : paragraphes, citations, photos placées */
  blocs: BlocArticle[];
  /** Photos 2 à 4 (la photo 1 est « image ») */
  photos: PhotoArticle[];
  /** Signature personnelle d'une tribune / opinion (sinon « Rédaction ») */
  signature?: SignatureArticle;
  /** Localisation éditoriale (ex. « Kinshasa ») */
  lieu?: string;
  rubrique: string; // slug (taxonomie article 2 du cahier)
  /** Libellé d'affichage optionnel du badge (ex. « Entrepreneuriat ») */
  badge?: string;
  auteur: string;
  type_contenu: TypeContenu;
  statut: StatutArticle;
  urgent?: boolean;
  image?: string;
  image_alt?: string;
  image_legende?: string;
  image_credit?: string;
  /** Dimensions réelles de la photo à la une (pixels), quand elles sont connues */
  image_largeur?: number;
  image_hauteur?: number;
  meta_description: string;
  vues: number;
  publie_le: string; // ISO
  rectifie_le?: string;
  cree_le: string;
}

export interface Commentaire {
  id: string;
  article_slug: string;
  auteur: string;
  contenu: string;
  statut: StatutCommentaire;
  cree_le: string;
  motif?: string;
}

export interface AbonnePush {
  id: string;
  appareil: string;
  topics: string[];
  actif: boolean;
  cree_le: string;
}

export interface EnvoiPush {
  id: string;
  titre: string;
  message: string;
  rubrique: string;
  destinataires: number;
  clics: number;
  envoye_le: string;
}

export interface AuditLog {
  id: string;
  acteur: string;
  action: string;
  cible: string;
  details?: string;
  cree_le: string;
}

export interface Session {
  id: string;
  nom_complet: string;
  email: string;
  role: Role;
}
