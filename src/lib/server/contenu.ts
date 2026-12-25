// =====================================================================
// Contenu public — requêtes RLS (anon) consommées par les pages et
// composants serveur. Source de vérité = base (aucune donnée en dur).
// =====================================================================
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { anon } from "./db";
import { DUREE_CACHE_PUBLIC, TAG_CONTENU_PUBLIC } from "./cache-public";
import type { Article, Commentaire, Rubrique } from "../types";
import { SIGNATURE_PUBLIQUE, signatureAffichee } from "../signature";
import { lireCorps } from "../corps-article";

/**
 * Met une lecture publique en cache à deux niveaux :
 *  - unstable_cache : partagé entre les visiteurs, étiqueté TAG_CONTENU_PUBLIC,
 *    vidé à chaque écriture (invaliderContenuPublic) et au plus tard après
 *    DUREE_CACHE_PUBLIC secondes ;
 *  - cache (React) : une même lecture n'est faite qu'une fois par requête
 *    (ex. l'article lu par generateMetadata puis par la page).
 * Les arguments font partie de la clé. Les valeurs sont sérialisées en JSON :
 * les fonctions enveloppées ne renvoient que des chaînes, nombres et tableaux.
 * Sous vitest (hors serveur Next) la lecture est directe.
 */
/**
 * Version de la FORME des données mises en cache. À changer chaque fois que la
 * façon de construire un article change (signature, champs ajoutés…) : la clé
 * change avec elle, et une version mise à jour du site ne relit jamais une
 * entrée préparée par l'ancien code (ex. une ancienne signature, constaté en
 * préproduction le 2026-12-25 juste après la mise à jour).
 */
const FORME_CACHE = "2026-12-25-signature";

function enCache<A extends unknown[], R>(lecture: (...args: A) => Promise<R>, cle: string) {
  if (process.env.VITEST) return lecture;
  return cache(unstable_cache(lecture, ["contenu", FORME_CACHE, cle], { tags: [TAG_CONTENU_PUBLIC], revalidate: DUREE_CACHE_PUBLIC }));
}

type LigneArticle = {
  id: string;
  slug: string;
  titre: string;
  chapo: string;
  contenu: unknown;
  image_url: string | null;
  image_alt: string | null;
  credit: string | null;
  legende: string | null;
  type: "fait" | "opinion" | "analyse";
  urgent: boolean;
  statut: string;
  publie_le: Date | null;
  rectifie_le: Date | null;
  cree_le: Date;
  vues: number;
  meta_description: string | null;
  rubrique_slug: string;
  rubrique_nom: string;
  auteur_nom: string | null;
  /** Dimensions réelles de la photo à la une (table medias), si elle y est */
  image_largeur: number | null;
  image_hauteur: number | null;
};

/** Chemin d'un média (table medias) d'après l'adresse publique de la photo :
 *  « …/storage/v1/object/public/medias/<chemin> » (Supabase) ou
 *  « /uploads/medias/<chemin> » (mode local). Même expression qu'en SQL. */
export const RE_CHEMIN_MEDIA = /\/medias\/([^?#]+)$/;

const SELECT_ARTICLE = `
  SELECT a.id, a.slug, a.titre, a.chapo, a.contenu, a.image_url, a.image_alt, a.credit, a.legende,
         a.type, a.urgent, a.statut, a.publie_le, a.rectifie_le, a.cree_le, a.vues,
         a.meta_description,
         r.slug AS rubrique_slug, r.nom AS rubrique_nom,
         p.nom_complet AS auteur_nom,
         m.largeur AS image_largeur, m.hauteur AS image_hauteur
    FROM articles a
    JOIN rubriques r ON r.id = a.rubrique_id
    LEFT JOIN profiles p ON p.id = a.auteur_id
    -- Dimensions réelles de la photo à la une (2026-12-25) : le cadre s'adapte
    -- au format de la photo au lieu de l'enfermer dans un cadre fixe. Jointure
    -- sur la clé unique medias.chemin ; une photo extérieure n'a pas de ligne.
    LEFT JOIN medias m ON m.chemin = substring(a.image_url from '/medias/([^?#]+)$')`;

function versArticle(l: LigneArticle): Article {
  // Corps lu par la règle commune (src/lib/corps-article.ts) : paragraphes,
  // citations et photos placées, DANS L'ORDRE où la rédaction les a écrits.
  const { blocs, photos, signature: signatureSaisie, lieu } = lireCorps(l.contenu);
  // Signature nommée affichée seulement pour une tribune (type « opinion ») ;
  // tout autre article est signé « Rédaction » (règle unique du 2026-12-25).
  const signature = signatureAffichee(l.type, signatureSaisie);
  return {
    id: l.id,
    slug: l.slug,
    titre: l.titre,
    chapeau: l.chapo,
    // Texte brut (paragraphes + citations) : temps de lecture, recherche…
    contenu: blocs.flatMap((b) =>
      b.type === "photo" || b.type === "separateur" ? [] : b.type === "liste" ? b.elements : [b.texte],
    ),
    blocs,
    photos,
    rubrique: l.rubrique_slug,
    badge: l.urgent ? "Urgent" : l.rubrique_nom,
    // Signature publique : « Rédaction » pour les articles de la rédaction
    // (affichage seulement : le compte auteur et les profils restent inchangés).
    // Seule une tribune signée garde le nom de son auteur (2026-12-25).
    auteur: signature?.nom ?? SIGNATURE_PUBLIQUE,
    signature,
    lieu,
    type_contenu: l.type,
    statut: l.statut as Article["statut"],
    urgent: l.urgent,
    image: l.image_url ?? undefined,
    image_alt: l.image_alt ?? undefined,
    image_legende: l.legende ?? undefined,
    image_credit: l.credit ?? undefined,
    ...(l.image_largeur && l.image_hauteur ? { image_largeur: l.image_largeur, image_hauteur: l.image_hauteur } : {}),
    meta_description: l.meta_description ?? l.chapo.slice(0, 160),
    vues: l.vues,
    publie_le: l.publie_le?.toISOString() ?? "",
    rectifie_le: l.rectifie_le?.toISOString(),
    cree_le: l.cree_le.toISOString(),
  };
}

/** Articles publiés (date de publication passée), du plus récent au plus ancien. */
async function lireArticlesPublies(limite = 20): Promise<Article[]> {
  const lignes = await anon((c) =>
    c.query<LigneArticle>(
      `${SELECT_ARTICLE}
        WHERE a.statut = 'publie' AND a.publie_le <= now()
        ORDER BY a.publie_le DESC
        LIMIT $1`,
      [limite],
    ),
  );
  return lignes.rows.map(versArticle);
}

/** Un article publié par son slug (null si introuvable/retiré). */
async function lireArticleParSlug(slug: string): Promise<Article | null> {
  const lignes = await anon((c) =>
    c.query<LigneArticle>(
      `${SELECT_ARTICLE} WHERE a.slug = $1 AND a.statut = 'publie' AND a.publie_le <= now()`,
      [slug],
    ),
  );
  if (!lignes.rows.length) return null;
  const article = versArticle(lignes.rows[0]);
  return { ...article, photos: await avecDimensions(article.photos) };
}

/**
 * Ajoute aux photos 2 à 4 leurs dimensions réelles (table medias), pour que la
 * page réserve exactement leur place et que les rangées de photos gardent les
 * proportions de chacune. Une photo inconnue de la table reste sans dimensions
 * (affichage par défaut) ; une erreur de lecture ne bloque jamais l'article.
 */
async function avecDimensions(photos: Article["photos"]): Promise<Article["photos"]> {
  const chemins = photos.map((p) => RE_CHEMIN_MEDIA.exec(p.url)?.[1]).filter((c): c is string => !!c);
  if (!chemins.length) return photos;
  try {
    const lignes = await anon((c) =>
      c.query<{ chemin: string; largeur: number | null; hauteur: number | null }>(
        `SELECT chemin, largeur, hauteur FROM medias WHERE chemin = ANY($1::text[])`,
        [chemins],
      ),
    );
    const dims = new Map(lignes.rows.filter((l) => l.largeur && l.hauteur).map((l) => [l.chemin, l]));
    return photos.map((p) => {
      const d = dims.get(RE_CHEMIN_MEDIA.exec(p.url)?.[1] ?? "");
      return d ? { ...p, largeur: d.largeur!, hauteur: d.hauteur! } : p;
    });
  } catch {
    return photos;
  }
}

/** Articles publiés d'une rubrique. */
async function lireArticlesParRubrique(slug: string, limite = 60): Promise<Article[]> {
  const lignes = await anon((c) =>
    c.query<LigneArticle>(
      `${SELECT_ARTICLE}
        WHERE a.statut = 'publie' AND a.publie_le <= now() AND r.slug = $1
        ORDER BY a.publie_le DESC
        LIMIT $2`,
      [slug, limite],
    ),
  );
  return lignes.rows.map(versArticle);
}

/** Les plus vus (sidebar « Les plus lus »). */
async function lirePopulaires(limite = 5): Promise<Article[]> {
  const lignes = await anon((c) =>
    c.query<LigneArticle>(
      `${SELECT_ARTICLE}
        WHERE a.statut = 'publie' AND a.publie_le <= now()
        ORDER BY a.vues DESC, a.publie_le DESC
        LIMIT $1`,
      [limite],
    ),
  );
  return lignes.rows.map(versArticle);
}

/** Autres articles de la même rubrique. */
async function lireMemesRubrique(rubrique: string, exclu: string, limite = 4): Promise<Article[]> {
  const lignes = await anon((c) =>
    c.query<LigneArticle>(
      `${SELECT_ARTICLE}
        WHERE a.statut = 'publie' AND a.publie_le <= now()
          AND r.slug = $1 AND a.slug <> $2
        ORDER BY a.publie_le DESC
        LIMIT $3`,
      [rubrique, exclu, limite],
    ),
  );
  return lignes.rows.map(versArticle);
}

/** Taxonomie active (navigation, pages rubriques). */
async function lireRubriques(): Promise<Rubrique[]> {
  const lignes = await anon((c) =>
    c.query<Rubrique>(
      `SELECT slug, nom, description, couleur, ordre, pre_moderation
         FROM rubriques WHERE actif ORDER BY ordre, nom`,
    ),
  );
  return lignes.rows;
}

async function lireRubriqueParSlug(slug: string): Promise<Rubrique | null> {
  const lignes = await anon((c) =>
    c.query<Rubrique>(`SELECT slug, nom, description, couleur, ordre, pre_moderation
         FROM rubriques WHERE slug = $1 AND actif`, [slug]),
  );
  return lignes.rows[0] ?? null;
}

/** Rubriques les plus productives (sidebar « Rubriques populaires »). */
async function lireRubriquesPopulaires(limite = 8): Promise<{ slug: string; nom: string; compte: number }[]> {
  const lignes = await anon((c) =>
    c.query<{ slug: string; nom: string; compte: string }>(
      `SELECT r.slug, r.nom, count(a.id)::text AS compte
         FROM rubriques r
         JOIN articles a ON a.rubrique_id = r.id AND a.statut = 'publie' AND a.publie_le <= now()
        WHERE r.actif
        GROUP BY r.slug, r.nom, r.ordre
        ORDER BY compte DESC, r.ordre
        LIMIT $1`,
      [limite],
    ),
  );
  return lignes.rows.map((l) => ({ ...l, compte: Number(l.compte) }));
}

/** Titres du fil « A la une » (ticker). */
async function lireTitresTicker(limite = 6): Promise<string[]> {
  const lignes = await anon((c) =>
    c.query<{ titre: string; rubrique_nom: string }>(
      `SELECT a.titre, r.nom AS rubrique_nom
         FROM articles a JOIN rubriques r ON r.id = a.rubrique_id
        WHERE a.statut = 'publie' AND a.publie_le <= now()
        ORDER BY a.publie_le DESC LIMIT $1`,
      [limite],
    ),
  );
  return lignes.rows.map((l) => `${l.rubrique_nom} — ${l.titre}`);
}

// ---- Lectures publiques exposées, mises en cache (voir enCache) ----
export const articlesPublies = enCache(lireArticlesPublies, "articlesPublies");
export const articleParSlug = enCache(lireArticleParSlug, "articleParSlug");
export const articlesParRubrique = enCache(lireArticlesParRubrique, "articlesParRubrique");
export const populaires = enCache(lirePopulaires, "populaires");
export const memesRubrique = enCache(lireMemesRubrique, "memesRubrique");
export const rubriques = enCache(lireRubriques, "rubriques");
export const rubriqueParSlug = enCache(lireRubriqueParSlug, "rubriqueParSlug");
export const rubriquesPopulaires = enCache(lireRubriquesPopulaires, "rubriquesPopulaires");
export const titresTicker = enCache(lireTitresTicker, "titresTicker");

/** Diapos du slider : derniers publiés (avec ou sans image). */
export async function diaposSlider(limite = 5): Promise<{ src?: string; alt: string; slug: string }[]> {
  const articles = await articlesPublies(limite);
  return articles.map((a) => ({ src: a.image, alt: a.titre, slug: a.slug }));
}

/** Commentaires approuvés d'un article (rendering serveur initial). */
export async function commentairesApprouves(slug: string): Promise<Commentaire[]> {
  const lignes = await anon((c) =>
    c.query<{ id: string; contenu: string; cree_le: Date; auteur: string }>(
      // LEFT JOIN : un visiteur sans compte signe avec son pseudonyme
      `SELECT cm.id, cm.contenu, cm.cree_le, coalesce(p.nom_complet, cm.auteur_nom, 'Lecteur') AS auteur
         FROM commentaires cm
         JOIN articles a ON a.id = cm.article_id
         LEFT JOIN profiles p ON p.id = cm.auteur_id
        WHERE a.slug = $1 AND cm.statut = 'approuve'
        ORDER BY cm.cree_le ASC
        LIMIT 100`,
      [slug],
    ),
  );
  return lignes.rows.map((l) => ({
    id: l.id,
    article_slug: slug,
    auteur: l.auteur,
    contenu: l.contenu,
    statut: "approuve" as const,
    cree_le: l.cree_le.toISOString(),
  }));
}

/** Recherche plein texte (pagination simple pour la page). */
export async function rechercher(q: string, limite = 20): Promise<Article[]> {
  const lignes = await anon((c) =>
    c.query<LigneArticle>(
      `${SELECT_ARTICLE}
        WHERE a.statut = 'publie' AND a.publie_le <= now()
          AND a.recherche @@ plainto_tsquery('french', $1)
        ORDER BY a.publie_le DESC
        LIMIT $2`,
      [q, limite],
    ),
  );
  return lignes.rows.map(versArticle);
}
