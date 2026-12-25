// =====================================================================
// Schémas Zod partagés — TOUTE entrée d'API passe par ici (cahier §API).
// =====================================================================
import { z } from "zod";
import { erreurPhotosContenu } from "../corps-article";
import { imageAcceptee } from "@/lib/images";

// Messages d'erreur par défaut en français (ils remontent tels quels au formulaire).
z.config(z.locales.fr());

export const reSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Contenu d'article (JSON de l'éditeur) : objet ou texte, taille bornée. */
const contenuArticle = z
  .unknown()
  .refine((v) => JSON.stringify(v ?? null).length <= 200_000, {
    message: "contenu trop volumineux (200 Ko max)",
  })
  // Photos 2 à 4 rangées dans le contenu : mêmes règles que la photo à la une
  // (adresse http(s) ou chemin du site, texte alternatif), 4 photos au total.
  .superRefine((v, ctx) => {
    const message = erreurPhotosContenu(v);
    if (message) ctx.addIssue({ code: "custom", message });
  });

export const schemaPagination = z.object({
  page: z.coerce.number().int().min(1).max(500).default(1),
  limite: z.coerce.number().int().min(1).max(50).default(20),
  rubrique: z.string().regex(reSlug, "slug de rubrique invalide").optional(),
});

export const schemaArticleCreer = z.object({
  titre: z.string().trim().min(3).max(200),
  chapo: z.string().trim().min(10).max(500),
  contenu: contenuArticle,
  rubrique: z.string().regex(reSlug, "slug de rubrique invalide"),
  type: z.enum(["fait", "opinion", "analyse"]).default("fait"),
  urgent: z.boolean().default(false),
});

export const schemaArticleMaj = z
  .object({
    titre: z.string().trim().min(3).max(200).optional(),
    chapo: z.string().trim().min(10).max(500).optional(),
    contenu: contenuArticle.optional(),
    rubrique: z.string().regex(reSlug, "slug de rubrique invalide").optional(),
    type: z.enum(["fait", "opinion", "analyse"]).optional(),
    urgent: z.boolean().optional(),
    meta_description: z.string().trim().max(300).optional(),
    // Image : URL publique HTTP(S), ou chemin du site lui-même (« /Assets/… », « /uploads/… »).
    // Les chemins « //hôte » (vers un autre site) et les remontées « .. » sont refusés.
    image_url: z
      .string()
      .trim()
      .max(2048)
      .refine(imageAcceptee, "l’image doit être une URL HTTP/HTTPS ou un chemin du site (/…)")
      .nullable()
      .optional(),
    image_alt: z.string().trim().min(3).max(300).nullable().optional(),
    legende: z.string().trim().max(500).nullable().optional(),
    credit: z.string().trim().max(200).nullable().optional(),
    motsCles: z.array(z.string().trim().min(2).max(50)).max(20).optional(),
  })
  .superRefine((v, ctx) => {
    if (typeof v.image_url === "string" && (!v.image_alt || v.image_alt.trim().length < 3)) {
      ctx.addIssue({ code: "custom", path: ["image_alt"], message: "le texte alternatif est obligatoire pour l’image" });
    }
  })
  .refine((v) => Object.keys(v).length > 0, { message: "aucun champ à mettre à jour" });

export const schemaRecherche = z.object({
  q: z.string().trim().min(2).max(100),
  page: z.coerce.number().int().min(1).max(200).default(1),
  limite: z.coerce.number().int().min(1).max(50).default(20),
});

/** Transitions du workflow éditorial (RPC en base). */
export const schemaWorkflow = z.discriminatedUnion("action", [
  z.object({ action: z.literal("soumettre") }),
  z.object({ action: z.literal("renvoyer"), motif: z.string().trim().min(3).max(500).optional() }),
  z.object({ action: z.literal("programmer"), date: z.string().datetime({ offset: true }) }),
  z.object({ action: z.literal("publier") }),
  z.object({ action: z.literal("retirer"), motif: z.string().trim().min(3).max(500) }),
  z.object({
    action: z.literal("rectifier"),
    motif: z.string().trim().min(3).max(500),
    titre: z.string().trim().min(3).max(200).optional(),
    chapo: z.string().trim().min(10).max(500).optional(),
    contenu: contenuArticle.optional(),
  }),
  z.object({ action: z.literal("supprimer") }),
]);

/** Commentaires (spec « Commentaires et modération »). */
export const schemaCommentaireCreer = z.object({
  article: z.string().regex(reSlug, "slug d'article invalide"),
  contenu: z.string().trim().min(2, "2 caractères minimum").max(2000, "2000 caractères maximum"),
  parent: z.string().uuid("identifiant de commentaire invalide").optional(),
  // Visiteur sans compte : nom ou pseudonyme (ignoré pour un compte connecté)
  nom: z.string().trim().min(2, "nom ou pseudonyme : 2 caractères minimum").max(60, "60 caractères maximum").optional(),
  // Piège à robots : champ invisible, toujours vide chez un humain
  site: z.string().max(200).optional(),
  // Jeton signé délivré avec la page (preuve d'affichage + délai minimal)
  jeton: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  t: z.number().int().positive().optional(),
});

export const schemaSignalement = z.object({
  motif: z.string().trim().max(500).optional(),
});

export const schemaModeration = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approuver") }),
  z.object({ action: z.literal("refuser"), motif: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("masquer"), motif: z.string().trim().min(3).max(500) }),
  // Correction du texte par la direction (l'original reste en base)
  z.object({ action: z.literal("modifier"), contenu: z.string().trim().min(2, "2 caractères minimum").max(2000, "2000 caractères maximum") }),
]);

/** Abonnements push (spec « Notifications push »). */
export const schemaAbonnementPush = z.object({
  endpoint: z.string().url("endpoint invalide").min(30).max(1000),
  p256dh: z.string().min(10).max(500),
  auth: z.string().min(10).max(500),
  rubriques: z.array(z.string().regex(reSlug)).max(30).default([]),
  urgent: z.boolean().default(false),
  appareil: z.string().trim().max(100).optional(),
});

export const schemaDesabonnementPush = z.object({
  endpoint: z.string().url("endpoint invalide").min(30).max(1000),
});

export const schemaClicPush = z.object({
  envoi: z.string().uuid("identifiant d'envoi invalide"),
  sub: z.string().uuid("identifiant d'abonnement invalide").optional(),
});

/** Droit de réponse (art.4) : dépôt public + traitement DG/REC. */
export const schemaDroitReponse = z.object({
  demandeur_nom: z.string().trim().min(2).max(120),
  organisation: z.string().trim().max(120).optional(),
  contact: z.string().trim().email("e-mail invalide").max(200),
  texte_demande: z.string().trim().min(20, "20 caractères minimum").max(5000),
  article_slug: z.string().regex(reSlug).optional(),
  /** Honeypot : rempli = robot, dépot simulé sans écriture. */
  site: z.string().max(200).optional(),
});

export const schemaDroitReponseMaj = z.discriminatedUnion("statut", [
  z.object({ statut: z.literal("en_cours") }),
  z.object({ statut: z.literal("traitee"), reponse_publiee: z.string().trim().min(20).max(5000).optional() }),
  z.object({ statut: z.literal("publiee"), reponse_publiee: z.string().trim().min(20, "20 caractères minimum").max(5000) }),
  z.object({ statut: z.literal("rejettee"), motif_rejet: z.string().trim().min(3, "motif requis").max(500) }),
]);

export const schemaAuditRecherche = z.object({
  action: z.string().trim().max(100).optional(),
  cible_type: z.string().trim().max(100).optional(),
  avant: z.string().regex(/^\d+$/).optional(),
  limite: z.coerce.number().int().min(1).max(100).default(50),
});

export const schemaSettingsMaj = z.object({
  cle: z.string().regex(/^[a-z0-9_.]+$/, "clé invalide (a-z0-9_.)").max(100),
  valeur: z.unknown().optional(),
});

export const schemaNewsletterInscription = z.object({
  email: z.string().trim().email("e-mail invalide").max(200),
  /** Honeypot : rempli = robot, inscription simulée sans écriture. */
  site: z.string().max(200).optional(),
});

export const schemaRevalidate = z
  .object({
    tags: z.array(z.string().min(1).max(100)).max(20).default([]),
    paths: z.array(z.string().min(1).max(200)).max(50).default([]),
  })
  .refine((d) => d.tags.length > 0 || d.paths.length > 0, {
    message: "tags ou paths requis",
  });

/** Gestion des comptes (cahier F-40) — écritures = RPC DG uniquement. */
export const rolesUtilisateur = [
  "directeur_general",
  "redacteur_en_chef",
  "journaliste",
  "moderateur",
  "lecteur",
] as const;

export const schemaInviter = z.object({
  email: z.string().trim().email("e-mail invalide").max(200),
  role: z.enum(rolesUtilisateur).default("lecteur"),
  nom: z.string().trim().min(2).max(120).optional(),
});

export const schemaAccepter = z.object({
  jeton: z.string().regex(/^[0-9a-f]{40,128}$/, "jeton d'invitation invalide"),
});

export const schemaUserMaj = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("desactiver"),
    motif: z.string().trim().min(3, "motif requis").max(500),
  }),
  z.object({ action: z.literal("reactiver") }),
  z.object({ action: z.literal("changer_role"), role: z.enum(rolesUtilisateur) }),
  z.object({
    action: z.literal("debannir"),
    motif: z.string().trim().min(3, "motif requis").max(500).optional(),
  }),
]);

/** Taxonomie : rubriques, sous-rubriques, mots-clés (gestion). */
export const schemaRubriqueCreer = z.object({
  slug: z.string().regex(reSlug, "slug invalide"),
  nom: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  couleur: z.string().regex(/^#[0-9a-fA-F]{6}$/, "couleur #RRGGBB attendue").optional(),
  ordre: z.coerce.number().int().min(1).max(999),
  pre_moderation: z.boolean().default(false),
});

export const schemaRubriqueMaj = z
  .object({
    nom: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(300).nullable().optional(),
    couleur: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
    ordre: z.coerce.number().int().min(1).max(999).optional(),
    actif: z.boolean().optional(),
    pre_moderation: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "aucun champ à mettre à jour" });

export const schemaSousRubriqueCreer = z.object({
  rubrique: z.string().regex(reSlug, "slug de rubrique invalide"),
  slug: z.string().regex(reSlug, "slug invalide"),
  nom: z.string().trim().min(2).max(80),
  ordre: z.coerce.number().int().min(1).max(999).default(1),
});

export const schemaSousRubriqueMaj = z
  .object({
    slug: z.string().regex(reSlug).optional(),
    nom: z.string().trim().min(2).max(80).optional(),
    ordre: z.coerce.number().int().min(1).max(999).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "aucun champ à mettre à jour" });

export const schemaMotCle = z.object({
  libelle: z.string().trim().min(2).max(60),
});

/* ---------- Authentification (F-40bis) ---------- */
export const schemaConnexion = z.object({
  email: z.string().trim().email("e-mail invalide").max(200),
  mot_de_passe: z.string().min(1, "mot de passe requis").max(200),
});

export const schemaInscription = z.object({
  email: z.string().trim().email("e-mail invalide").max(200),
  mot_de_passe: z.string().min(8, "8 caractères minimum").max(200),
  nom_complet: z.string().trim().min(2).max(120),
});

export const schemaOublie = z.object({
  email: z.string().trim().email("e-mail invalide").max(200),
});

export const schemaReinitialiser = z
  .object({
    // Doc Supabase Auth : token_hash (lien e-mail) OU code à6 chiffres
    // (alors l'e-mail du compte est requis pour vérifier).
    jeton: z.string().min(6).max(64),
    mot_de_passe: z.string().min(8, "8 caractères minimum").max(200),
    email: z.string().email("e-mail invalide").max(200).optional(),
  })
  .refine((d) => /^[0-9a-f]{48,64}$/i.test(d.jeton) || (/^\d{6}$/.test(d.jeton) && !!d.email), {
    message: "jeton invalide (hash hexadécimal, ou code6 chiffres + e-mail)",
  });

export const schemaContact = z.object({
  nom: z.string().trim().min(2).max(120),
  email: z.string().trim().email("e-mail invalide").max(200),
  sujet: z.string().trim().min(3).max(150),
  message: z.string().trim().min(10, "10 caractères minimum").max(3000),
  /** Honeypot : rempli = robot, dépôt simulé sans écriture. */
  site: z.string().max(200).optional(),
});

export const schemaMotif = z.object({
  motif: z.string().trim().min(3, "motif requis (3 caractères minimum)").max(500),
});

export type ArticleCreer = z.infer<typeof schemaArticleCreer>;
export type ArticleMaj = z.infer<typeof schemaArticleMaj>;
export type WorkflowDemande = z.infer<typeof schemaWorkflow>;
